import * as FileSystem from 'expo-file-system/legacy';
import { indexColonFilenames, parseWhatsAppChatTextAsync, type ChatParseResult } from '../lib/chatParser';
import { classifyMedia, isSupportedForMvp } from '../lib/mediaClassifier';
import { attachChatRecordsToMedia } from '../lib/matcher';
import { normalizeFilename } from '../lib/filename';
import { CHAT_TRANSCRIPT_SENDER } from '../lib/mediaMetadata';
import { logger } from '../lib/logger';
import { extractSupportedZipEntries } from '../native/zipExtractor';
import { getChatStampNativeModule } from '../native/chatStampNativeModule';
import { listTranscriptOptions, type TranscriptChoice } from '../lib/transcriptDetection';
import { PipelineError, TranscriptChoiceRequired, asPipelineError } from '../lib/pipelineErrors';
import { createOperationId } from '../lib/operationProgress';
import { toTranscriptEntries } from '../lib/transcriptMessages';
import { getWallTime, readLocalChatTime } from '../lib/whatsappDate';
import { outputChatName } from '../lib/outputOrganization';
import type { ArchiveInputMessage, ConversationImport } from '../lib/conversationArchive';
import type { ChatMediaRecord, ExtractedMediaFile, ImportSummary, ProcessingProgress } from '../types/media';

export type ImportPipelineResult = {
  conversationImport?: ConversationImport;
  workingDirectory: string;
  operationId: string;
  archiveFingerprint: string;
  chatRecords: ChatMediaRecord[];
  skippedChatLines: string[];
  mediaFiles: ExtractedMediaFile[];
  importSummary: ImportSummary;
  extraction: {
    extractedCount: number;
    skippedCount: number;
    extractionMode: 'native-selective';
  };
};

export type ImportWhatsAppZipParams = {
  zipUri: string;
  zipName: string;
  timeZone?: string;
  transcriptChoice?: TranscriptChoice;
  operationId?: string;
  onProgress?: (progress: ProcessingProgress) => void;
};

export { CHAT_TRANSCRIPT_SENDER };

export async function importWhatsAppZip({
  zipUri, zipName,
  timeZone, transcriptChoice,
  operationId = createOperationId('import'),
  onProgress
}: ImportWhatsAppZipParams): Promise<ImportPipelineResult> {
  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory) {
    throw new PipelineError('IO_ERROR', 'App cache directory is not available.');
  }

  const workingDirectory = `${cacheDirectory}chatstamp/${operationId}/`;
  const extractionDirectory = `${workingDirectory}extracted/`;

  try {
    logger.info('Import started');
    await FileSystem.makeDirectoryAsync(extractionDirectory, { intermediates: true });
    const extraction = await extractSupportedZipEntries(zipUri, extractionDirectory, operationId, onProgress);
    logger.debug('ZIP entries discovered', {
      extractedCount: extraction.extractedCount,
      skippedCount: extraction.skippedCount,
      mediaFiles: extraction.mediaFiles.length
    });
    const choices = listTranscriptOptions(extraction.transcriptCandidates, extraction.mediaFiles);
    if (choices.length === 0) throw new PipelineError('NO_TRANSCRIPT');
    const choice = transcriptChoice
      ? transcriptChoice.archiveFingerprint === extraction.archiveFingerprint && choices.find((item) => item.index === transcriptChoice.index)
      : choices.length === 1 && choices[0];
    if (!choice) throw new TranscriptChoiceRequired(extraction.archiveFingerprint, choices);
    const transcript = extraction.transcriptCandidates[choice.index];
    if (transcript.sizeBytes > MAX_TRANSCRIPT_BYTES) throw new PipelineError('ARCHIVE_LIMIT', 'Transcript exceeds the 16 MiB parsing limit.');
    logger.debug('Transcript selected', { textFiles: extraction.transcriptCandidates.length });

    const occurrences = new Map<string, number>();
    const extractedMediaFiles = [...extraction.mediaFiles, ...extraction.transcriptCandidates.filter((candidate) => candidate !== transcript)]
      .filter((file) => isSupportedForMvp(file.filename))
      .map<ExtractedMediaFile>((file) => {
        const sourcePath = file.sourcePath.replace(/\\/g, '/');
        const occurrence = occurrences.get(sourcePath) ?? 0;
        occurrences.set(sourcePath, occurrence + 1);
        return {
          id: JSON.stringify([sourcePath, occurrence]),
          filename: file.filename,
          normalizedFilename: normalizeFilename(file.filename),
          sourcePath,
          modificationTime: file.modificationTime ?? undefined,
          sizeBytes: file.sizeBytes,
          contentDigest: file.contentDigest,
          uri: file.uri,
          mediaType: classifyMedia(file.filename),
          sourceKind: 'zip-media'
        };
      });
    const chatText = await FileSystem.readAsStringAsync(transcript.uri);
    const parsedChat = await parseWhatsAppChatTextAsync(chatText, extractedMediaFiles, {
      timeZone, skippedPaths: extraction.skippedEntries.map((entry) => entry.sourcePath)
    });
    if (!parsedChat.preview.totalMessages) throw new PipelineError('NO_TRANSCRIPT');
    logger.debug('Number of parsed messages', parsedChat.preview.totalMessages);
    if (extractedMediaFiles.length === 0) {
      logger.warn('No supported media files found in export', {
        textFiles: extraction.transcriptCandidates.length,
        chatRecords: parsedChat.records.length
      });
    }

    const matchedMediaFiles = attachChatRecordsToMedia(
      extractedMediaFiles, parsedChat.records, parsedChat.timeZone, parsedChat.timeZoneAssumed
    );
    const transcriptFile = { ...buildTranscriptFile(transcript.uri, transcript.filename, parsedChat), sizeBytes: transcript.sizeBytes };
    const chosenTranscript = { ...transcriptFile, sourceTranscriptPath: transcript.sourcePath };
    const mediaFiles = [chosenTranscript, ...matchedMediaFiles.map((file) => file.matchedRecord
      ? { ...file, sourceTranscriptPath: transcript.sourcePath } : file)];
    logger.debug('Number of media references matched', parsedChat.records.length);
    const importSummary = buildImportSummary(matchedMediaFiles, parsedChat, {
      extractedCount: extraction.extractedCount,
      skippedCount: extraction.skippedCount,
      skippedEntries: extraction.skippedEntries,
      extractionMode: extraction.extractionMode
    });

    logger.debug('Attachment reconciliation', { references: parsedChat.attachmentReferences,
      missing: parsedChat.missingAttachmentReferences, ambiguous: parsedChat.ambiguousAttachmentReferences });
    logger.info('Import completed', {
      matchedMedia: importSummary.matchedMedia,
      photos: importSummary.photos,
      videos: importSummary.videos,
      other: matchedMediaFiles.length - importSummary.photos - importSummary.videos
    });

    return {
      conversationImport: {
        ...buildConversationImport(chatText, parsedChat, zipName, chosenTranscript.id, transcript.contentDigest, matchedMediaFiles),
        sourceArchiveDigest: extraction.archiveFingerprint
      },
      workingDirectory,
      operationId,
      archiveFingerprint: extraction.archiveFingerprint,
      chatRecords: parsedChat.records,
      skippedChatLines: parsedChat.skippedLines,
      mediaFiles,
      importSummary,
      extraction: {
        extractedCount: extraction.extractedCount,
        skippedCount: extraction.skippedCount,
        extractionMode: extraction.extractionMode
      }
    };
  } catch (error) {
    await clearWorkingDirectory(workingDirectory);
    throw asPipelineError(error);
  }
}

function buildTranscriptFile(
  chatFileUri: string, chatFilename: string | null | undefined, parsedChat: ChatParseResult
): ExtractedMediaFile {
  const filename = chatFilename?.trim() || '_chat.txt';
  const normalizedFilename = normalizeFilename(filename);
  const id = `chat-transcript:${normalizedFilename}`;
  const dateIso = parsedChat.latestMessageDateIso ?? undefined;
  const record: ChatMediaRecord | undefined = dateIso ? {
    id,
    filename,
    normalizedFilename,
    sender: CHAT_TRANSCRIPT_SENDER,
    messageDateIso: dateIso,
    rawLine: ''
  } : undefined;

  return {
    id,
    filename,
    normalizedFilename,
    uri: chatFileUri,
    mediaType: 'document',
    sourceKind: 'chat-transcript',
    matchedRecord: record,
    dateSource: dateIso ? 'chat' : 'none',
    dateIso,
    datePrecision: parsedChat.latestPrecision,
    dateAmbiguous: parsedChat.latestAmbiguous,
    timeZone: parsedChat.timeZone,
    timeZoneAssumed: parsedChat.timeZoneAssumed,
    transcriptPreview: parsedChat.preview
  };
}

function buildImportSummary(
  mediaFiles: ExtractedMediaFile[],
  parsed: ChatParseResult,
  extraction: { extractedCount: number; skippedCount: number; skippedEntries: ImportSummary['skippedEntries']; extractionMode: 'native-selective' }
): ImportSummary {
  const matchedMedia = parsed.records.length;
  const count = (type: string) => mediaFiles.filter((file) => file.mediaType === type).length;
  const sourceCount = (source: ExtractedMediaFile['dateSource']) => mediaFiles.filter((file) => file.dateSource === source).length;

  return {
    chatRecords: matchedMedia,
    skippedChatLines: parsed.skippedLines.length,
    parsedMessages: parsed.preview.totalMessages,
    attachmentReferences: parsed.attachmentReferences,
    missingAttachmentReferences: parsed.missingAttachmentReferences,
    ambiguousAttachmentReferences: parsed.ambiguousAttachmentReferences,
    excludedAttachmentReferences: parsed.excludedAttachmentReferences,
    undatableAttachmentReferences: parsed.undatableAttachmentReferences,
    omittedMediaMessages: parsed.omittedMediaMessages,
    filenameDates: sourceCount('filename'),
    archiveDates: sourceCount('zip-entry'),
    undatedFiles: sourceCount('none'),
    extractedEntries: extraction.extractedCount,
    skippedZipEntries: extraction.skippedCount,
    skippedEntries: extraction.skippedEntries,
    matchedMedia,
    unmatchedMedia: mediaFiles.length - matchedMedia,
    senders: parsed.senderCount,
    photos: count('photo'),
    videos: count('video'),
    voice: count('voice'),
    audio: count('audio'),
    stickers: count('sticker'),
    gifs: count('gif'),
    documents: count('document'),
    unknown: count('unknown'),
    extractionMode: extraction.extractionMode
  };
}

export async function clearWorkingDirectory(workingDirectory?: string): Promise<boolean> {
  if (!workingDirectory) return false;

  try {
    await getChatStampNativeModule().releaseImportAsync('', workingDirectory, '');
    logger.debug('Cache cleanup', { workingDirectory, ok: true });
    return true;
  } catch (error) {
    logger.warn('Cache cleanup failed', { workingDirectory, error });
    return false;
  }
}

export const MAX_TRANSCRIPT_BYTES = 16 * 1024 * 1024;

export function buildConversationImport(text: string, parsed: ChatParseResult, name: string, transcriptId: string,
  transcriptDigest: string | undefined, files: ExtractedMediaFile[]): ConversationImport {
  const assignments = new Map<number, { id: string; digest: string }[]>();
  const extraFiles: ConversationImport['extraFiles'] = [];
  for (const file of files) {
    if (!file.contentDigest) continue;
    const attachment = { id: file.id, digest: file.contentDigest };
    const index = file.matchedRecord?.messageIndex;
    if (index === undefined) extraFiles.push(attachment);
    else {
      const attachments = assignments.get(index) ?? [];
      attachments.push(attachment);
      assignments.set(index, attachments);
    }
  }
  const messages: ArchiveInputMessage[] = [];
  for (const entry of toTranscriptEntries(text, indexColonFilenames(files))) {
    if (entry.kind === 'day') continue;
    if (entry.kind === 'text') {
      messages.push({ entry });
      continue;
    }
    const local = entry.date && readLocalChatTime(entry.date, entry.time);
    const clock = local ? getWallTime(local, parsed.dateOrder) : undefined;
    const attachments = entry.kind === 'message' && entry.messageIndex !== undefined ? assignments.get(entry.messageIndex) : undefined;
    messages.push({ entry, clock, date: entry.date, attachments });
  }
  return { name: name.trim().replace(/\.zip$/i, '') || outputChatName(name), importedAt: new Date().toISOString(), transcriptId, transcriptDigest, messages, extraFiles };
}
