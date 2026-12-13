import type { CompletionSummary, ExportHistoryItem, ExtractedMediaFile, MediaTypeSelection, SaveFileResult } from '../types/media';
import { isMessageDateVerified } from '../lib/dateEvidence';
import { getSelectedSaveCandidates } from './selectionLogic';

export function createExportHistoryItem(params: {
  completion: CompletionSummary;
  conversationId?: string;
  files: ExtractedMediaFile[];
  selectedFileIds: ReadonlySet<string> | readonly string[];
  selectedMediaTypes: MediaTypeSelection;
  selectedSenders: string[];
  chatName: string;
  outputFolderPath: string;
  folderTreeUri?: string | null;
  now?: Date;
  archiveFingerprint?: string;
  workingDirectory?: string;
}): ExportHistoryItem {
  const selectedFiles = getSelectedSaveCandidates(
    params.files, params.selectedSenders, params.selectedMediaTypes, params.selectedFileIds
  ).map(({ file }) => file);
  const savedFiles = params.completion.results
    ?.filter((file) => file.ok && (file.outcome === 'saved' || file.outcome === undefined));
  const cancelled = params.completion.results?.length
    ? params.completion.results.filter((file) => file.outcome === 'cancelled').length
    : params.completion.cancelled ?? 0;
  const count = (type: string) => (savedFiles ?? selectedFiles).filter((file) => file.mediaType === type).length;
  const timestamp = params.now ?? new Date();
  const fixed = params.completion.dateCorrected;

  return {
    id: historyId(params.archiveFingerprint, params.workingDirectory, timestamp),
    exportFingerprint: params.archiveFingerprint,
    ...(params.conversationId ? { conversationId: params.conversationId } : {}),
    exportTimestampIso: timestamp.toISOString(),
    chatName: params.chatName,
    outputFolderPath: params.outputFolderPath,
    selectedSenders: params.selectedSenders,
    counts: {
      totalSaved: params.completion.saved,
      photos: count('photo'),
      videos: count('video'),
      voice: count('voice'),
      stickers: count('sticker'),
      documents: count('document'),
      failed: params.completion.failed,
      cancelled
    },
    saveMethod: params.completion.saveMethod ?? 'termux-parity',
    outputDirectory: params.completion.outputDirectory,
    folderTreeUri: params.folderTreeUri,
    allFilesHadTimestampsFixed: params.completion.saved > 0 && fixed >= params.completion.saved
      && params.completion.failed === 0 && cancelled === 0
      && historyDatesVerified(params.completion.results ?? []),
    savedFiles: params.completion.results
  };
}

function historyId(fingerprint: string | undefined, workingDirectory: string | undefined, timestamp: Date): string {
  if (workingDirectory !== undefined) {
    // Native import directories are direct cache children named by their operation ID.
    const session = workingDirectory.replace(/\/+$/, '').split('/').pop() ?? '';
    if (!/^[A-Za-z0-9-]{1,48}$/.test(session) || (fingerprint && !/^[a-f0-9]{64}$/i.test(fingerprint))) {
      throw new Error('The import session does not have a safe history identity.');
    }
    return fingerprint ? `export-${fingerprint}-${session}` : `export-session-${session}`;
  }
  return fingerprint ? `export-${fingerprint}` : `${timestamp.toISOString()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeHistoryResult(result: SaveFileResult): SaveFileResult {
  if (result.dateCorrectionVerified && !isMessageDateVerified(result)) result = { ...result, dateCorrectionVerified: false };
  if (result.outcome) return result;
  const insertedUri = result.insertedUri ?? result.scannedUri
    ?? (result.outputPath?.startsWith('content://') ? result.outputPath : null);
  return {
    ...result,
    insertedUri,
    destinationKind: insertedUri?.startsWith('content://media/') ? 'media-store'
      : insertedUri ? 'document-provider' : 'legacy-path',
    outputOwnershipUnknown: result.ok && result.copied !== true,
    outcome: result.failureReason === 'already-saved' ? 'skipped' : result.ok ? 'saved' : 'failed'
  };
}

export function normalizeHistoryItem(item: ExportHistoryItem): ExportHistoryItem {
  const savedFiles = item.savedFiles?.map(normalizeHistoryResult);
  const cancelled = savedFiles?.length ? savedFiles.filter((result) => result.outcome === 'cancelled').length
    : item.counts.cancelled;
  return {
    ...item,
    counts: { ...item.counts, cancelled },
    outputDirectory: item.outputDirectory || item.outputFolderPath,
    allFilesHadTimestampsFixed: item.allFilesHadTimestampsFixed && item.counts.failed === 0 && cancelled === 0
      && historyDatesVerified(savedFiles ?? []),
    savedFiles
  };
}

export function historyPresentation(item: ExportHistoryItem): {
  status: 'completed' | 'partial' | 'cancelled' | 'failed' | 'unknown';
  statusKey: string;
  descriptionKey: string;
  values: { saved: number; cancelled: number; failed: number };
} {
  const cancelled = item.savedFiles?.length ? item.savedFiles.filter((result) => result.outcome === 'cancelled').length
    : item.counts.cancelled;
  const values = { saved: item.counts.totalSaved, cancelled: cancelled ?? 0, failed: item.counts.failed };
  const descriptionKey = values.cancelled > 0 ? 'history.summaryCancelledCounts' : 'history.summaryCounts';
  if (values.cancelled > 0) return { status: values.saved > 0 ? 'partial' : 'cancelled',
    statusKey: values.saved > 0 ? 'history.partial' : 'history.cancelled', descriptionKey, values };
  if (values.failed > 0) return { status: values.saved > 0 ? 'partial' : 'failed',
    statusKey: values.saved > 0 ? 'history.partial' : 'history.needsCheck', descriptionKey, values };
  if (cancelled === undefined) return { status: 'unknown', statusKey: 'history.needsCheck', descriptionKey, values };
  return { status: 'completed', statusKey: 'history.completed', descriptionKey, values };
}

export function historyDatesVerified(results: SaveFileResult[]): boolean {
  return results.length > 0 && results.every(isMessageDateVerified);
}

export function createdOutputPendingDeletion(row: SaveFileResult): boolean {
  return row.ok && (row.outcome === 'saved' || (row.outcome === undefined && row.copied === true))
    && row.failureReason !== 'already-saved' && !row.outputOwnershipUnknown && !row.outputDeleted;
}

export function outputAddress(row: SaveFileResult): string | undefined {
  return row.insertedUri || row.scannedUri || row.outputPath || undefined;
}
