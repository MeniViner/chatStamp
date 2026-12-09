import type { AppSettings, CompletionSummary, ExportLayout, ExtractedMediaFile, MediaTypeSelection, ProcessingProgress, SaveFileResult } from '../types/media';
import { hasVerifiedSourceDate } from '../lib/dateEvidence';
import { getMimeTypeForMedia } from '../lib/mediaClassifier';
import { getSelectedSaveCandidates } from '../store/selectionLogic';
import { defaultOutputOrganization, legacyOutputFolderLabels, outputChatName, type OutputFolderLabels } from '../lib/outputOrganization';
import { clearWorkingDirectory } from './importService';
import { buildSaveSummary } from './saveSummary';
import { saveMediaNative } from '../native/nativeMediaSaver';
import { createOperationId } from '../lib/operationProgress';
import type { NativeSaveMediaResult } from '../native/chatStampNativeModule';
import { PipelineError } from '../lib/pipelineErrors';

export type RunSavePipelineParams = {
  files: ExtractedMediaFile[];
  selectedSenders: string[];
  selectedMediaTypes: MediaTypeSelection;
  selectedFileIds: ReadonlySet<string> | readonly string[];
  archiveFingerprint: string;
  sourceUri?: string;
  operationId?: string;
  notificationTitle?: string;
  notificationCancelLabel?: string;
  workingDirectory?: string;
  chatName?: string;
  chatFolderName?: string;
  folderLabels?: OutputFolderLabels;
  settings?: AppSettings;
  exportLayout?: ExportLayout;
  onProgress?: (progress: ProcessingProgress) => void;
};

export async function runSavePipeline({
  files, selectedSenders, selectedMediaTypes, selectedFileIds,
  archiveFingerprint, sourceUri, operationId = createOperationId('save'), workingDirectory, chatName, chatFolderName, folderLabels, settings, exportLayout, onProgress,
  notificationTitle = 'chatStamp', notificationCancelLabel = ''
}: RunSavePipelineParams): Promise<CompletionSummary> {
  const selected = getSelectedSaveCandidates(files, selectedSenders, selectedMediaTypes, selectedFileIds);
  const organization = settings?.outputOrganization ?? defaultOutputOrganization;
  const labels = { ...(folderLabels ?? legacyOutputFolderLabels) };
  const treeUri = settings?.saveDestinationMode === 'custom-folder' ? settings.customFolder?.treeUri : settings?.defaultFolder?.treeUri;
  if ((settings?.saveDestinationMode === 'custom-folder' || exportLayout) && !treeUri) {
    throw new PipelineError('PERMISSION_LOST');
  }

  const nativeResult = await saveMediaNative(selected.map(({ file, timestampMillis }) => ({
    entryId: file.id,
    sourceUri: file.uri,
    filename: file.filename,
    mediaType: file.mediaType,
    mimeType: getMimeTypeForMedia(file.filename, file.mediaType),
    timestampMillis,
    dateSource: file.dateSource ?? (file.matchedRecord ? 'chat' : 'none'),
    timeZone: file.timeZone,
    timeZoneAssumed: file.timeZoneAssumed,
    sourceDateIso: file.dateIso ?? file.matchedRecord?.messageDateIso,
    sourceClockText: file.matchedRecord?.sourceClockText,
    sourceTranscriptPath: file.sourceTranscriptPath,
    datePrecision: file.datePrecision,
    sourceIsTranscript: file.sourceKind === 'chat-transcript',
    messageIndex: file.matchedRecord?.messageIndex,
    whatsAppDateIso: file.matchedRecord?.messageDateIso,
    dateAmbiguous: file.dateAmbiguous ?? false,
    senderName: file.matchedRecord?.sender
  })), {
    archiveFingerprint,
    operationId,
    workingDirectory: workingDirectory ?? '',
    sourceUri,
    notificationTitle,
    notificationCancelLabel,
    chatName: outputChatName(chatName),
    chatFolderName: chatFolderName ?? outputChatName(chatName),
    folderLabels: labels,
    treeUri,
    duplicateHandling: organization.duplicateHandling,
    timestampFolder: organization.createExportTimestampFolder,
    organizationMode: exportLayout ?? organization.mode,
    alwaysUseMessageDate: settings?.alwaysUseMessageDate ?? true
  }, onProgress);

  const sources = new Map(selected.map((candidate) => [candidate.file.id, candidate]));
  const results = nativeResult.results.map((result) => {
    const candidate = sources.get(result.entryId);
    // An existing output keeps the evidence from the operation that wrote it.
    if (!candidate || result.outcome === 'skipped' || result.reconciled || result.sourceDateKind !== undefined) return result;
    const { file, timestampMillis } = candidate;
    return {
      ...result,
      originalTimestampMillis: timestampMillis ?? result.originalTimestampMillis,
      whatsAppDateIso: file.matchedRecord?.messageDateIso ?? null,
      sourceDateKind: file.dateSource,
      sourceTranscriptPath: file.sourceTranscriptPath, sourceClockText: file.matchedRecord?.sourceClockText,
      sourceDateIso: file.dateIso ?? file.matchedRecord?.messageDateIso,
      dateAmbiguous: file.dateAmbiguous ?? result.dateAmbiguous,
      timeZone: file.timeZone, timeZoneAssumed: file.timeZoneAssumed,
      datePrecision: file.datePrecision, sourceIsTranscript: file.sourceKind === 'chat-transcript',
      messageIndex: file.matchedRecord?.messageIndex, senderName: file.matchedRecord?.sender
    };
  });

  return summarizeNativeSave({ ...nativeResult, results }, workingDirectory, files.length, selected.length);
}

export async function summarizeNativeSave(
  nativeResult: Pick<NativeSaveMediaResult, 'mode' | 'folderTreeUri'> & { results: Omit<SaveFileResult, 'dateCorrectionVerified' | 'galleryMaySortByImportTime'>[] },
  workingDirectory?: string, totalFiles = nativeResult.results.length,
  selectedFiles = nativeResult.results.length
): Promise<CompletionSummary> {
  const results = nativeResult.results.map<SaveFileResult>((result) => {
    const verified = hasVerifiedSourceDate(result);
    return { ...result, dateCorrectionVerified: verified,
      galleryMaySortByImportTime: result.ok && isVisual(result) && result.dateVerification !== 'verified' };
  });
  const saved = results.filter((result) => result.outcome === 'saved');
  const failed = results.filter((result) => result.outcome === 'failed').length;
  const cancelled = results.filter((result) => result.outcome === 'cancelled').length;
  const skippedExisting = results.filter((result) => result.outcome === 'skipped').length;

  const cacheCleared = failed === 0 && cancelled === 0 && await clearWorkingDirectory(workingDirectory);
  const firstOutput = results.find((result) => result.ok && isVisual(result)) ?? results.find((result) => result.ok);
  return { ...buildSaveSummary({
    totalFiles,
    selectedFiles,
    saved: saved.length,
    failed,
    skippedExisting,
    cancelled,
    filesystemTimestampFixed: saved.filter((result) => result.filesystemTimestampFixed).length,
    exifFixed: saved.filter((result) => result.exifWritten).length,
    mp4MetadataFixed: saved.filter((result) => result.mp4MetadataFixed).length,
    dateCorrected: saved.filter((result) => result.dateCorrectionVerified).length,
    dateCorrectionFailed: saved.filter((result) => result.dateVerification === 'unverified').length,
    mayShowImportTime: saved.filter((result) => result.galleryMaySortByImportTime).length,
    cacheCleared,
    saveMethod: nativeResult.mode,
    outputDirectory: firstOutput?.exportDirectory ?? firstOutput?.outputDirectory,
    results
  }), ...(nativeResult.folderTreeUri ? { folderTreeUri: nativeResult.folderTreeUri } : {}) };
}

function isVisual(result: Pick<SaveFileResult, 'mediaType'>): boolean {
  return result.mediaType === 'photo' || result.mediaType === 'video'
    || result.mediaType === 'sticker' || result.mediaType === 'gif';
}
