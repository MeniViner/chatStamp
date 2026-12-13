import type { MediaType, SaveFileResult } from '../types/media';
import { createdOutputPendingDeletion, outputAddress } from '../store/historyLogic';
import { getMimeTypeForMedia } from '../lib/mediaClassifier';
import { getChatStampNativeModule } from './chatStampNativeModule';
import { MAX_SHARE_FILES, selectShareableOutputFiles, ShareLimitError } from '../lib/outputSharing';

type ShareableOutputFile = {
  uri?: string | null;
  path?: string | null;
  mimeType?: string | null;
  mediaType?: MediaType | null;
  filename?: string | null;
};

function outputFileToShareTarget(result: SaveFileResult): ShareableOutputFile {
  return {
    uri: result.insertedUri ?? result.scannedUri ?? (result.outputPath?.startsWith('content://') ? result.outputPath : null),
    path: result.outputPath?.startsWith('content://') ? null : result.outputPath,
    mimeType: mimeTypeForResult(result),
    mediaType: result.mediaType,
    filename: result.displayName ?? result.filename
  };
}

export async function shareOutputFiles(results: readonly SaveFileResult[], categories: readonly MediaType[]) {
  const selected = selectShareableOutputFiles(results, categories);
  if (selected.length > MAX_SHARE_FILES) throw new ShareLimitError(selected.length);
  const files = selected.map(outputFileToShareTarget);
  return getChatStampNativeModule().shareOutputFilesAsync(files);
}

export async function deleteOutputFiles(results: SaveFileResult[]) {
  const targets = results.filter((row) => createdOutputPendingDeletion(row) && outputAddress(row));
  if (!targets.length) return [];
  const response = await getChatStampNativeModule().deleteOutputFilesAsync(targets.map((row) => {
    const { uri, path } = outputFileToShareTarget(row);
    return { uri, path };
  }));
  // A partial or malformed response cannot authorize removing a history row.
  return response.results?.filter((entry) => entry.deleted && entry.target).map((entry) => entry.target!) ?? [];
}

function mimeTypeForResult(result: SaveFileResult): string {
  if (result.mimeType) return result.mimeType;
  if (result.mediaType === 'photo') return 'image/*';
  if (result.mediaType === 'video') return 'video/*';
  if (result.mediaType === 'sticker' || result.mediaType === 'gif') return 'image/*';
  if (result.mediaType === 'voice' || result.mediaType === 'audio') return 'audio/*';
  if (result.mediaType === 'document') return getMimeTypeForMedia(result.filename, 'document');
  return '*/*';
}


export async function canReadOutput(uri: string): Promise<boolean> {
  if (!uri.startsWith('content://')) return false;
  return getChatStampNativeModule().canReadSourceAsync(uri).catch(() => false);
}
