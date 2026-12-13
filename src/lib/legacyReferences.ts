import type { ArchivedOutput, ConversationImport } from './conversationArchive';
import type { SaveFileResult } from '../types/media';

// Old receipts lack pre-rewrite content hashes. Scope them to this export and
// message. They must never be considered equal to a media content digest.
export async function recoverReferences(input: ConversationImport, rows: SaveFileResult[],
  transcript: SaveFileResult, exportId: string, readable: (uri: string) => Promise<boolean>) {
  const outputs = new Map<string, ArchivedOutput>();
  const candidates = new Map<number, SaveFileResult | null>();
  for (const row of rows) {
    if (row.messageIndex == null || row.sourceIsTranscript || !row.ok || row.outputDeleted ||
      !row.insertedUri?.startsWith('content://') || row.sourceTranscriptPath !== transcript.sourceTranscriptPath) continue;
    candidates.set(row.messageIndex, candidates.has(row.messageIndex) ? null : row);
  }
  for (const message of input.messages) {
    const { entry } = message;
    if (entry.kind !== 'message' || entry.messageIndex === undefined || !entry.attachment) continue;
    const row = candidates.get(entry.messageIndex);
    if (!row?.insertedUri || row.senderName !== entry.sender || row.filename !== entry.attachment) continue;
    if (!await readable(row.insertedUri).catch(() => false)) continue;
    const id = 'receipt:' + JSON.stringify([exportId, entry.messageIndex]);
    const fingerprint = input.sourceArchiveDigest;
    const receipt = fingerprint && /^[a-f0-9]{64}$/i.test(fingerprint) && row.entryId
      ? 'receipt:' + JSON.stringify([fingerprint, row.entryId]) : id;
    message.attachments = [{ id, digest: receipt }];
    outputs.set(id, { uri: row.insertedUri, filename: row.displayName ?? row.filename, mediaType: row.mediaType });
  }
  return outputs;
}
