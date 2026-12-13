import type { ArchivedConversation, ArchivedOutput } from './conversationArchive';
import type { ExtractedMediaFile } from '../types/media';

export type MediaProbe = 'available' | 'deleted' | 'revoked' | 'unsupported' | 'corrupt' | 'readError';
export type MediaResolution =
  | { status: 'saved' | 'temporary' | 'alternate'; output: ArchivedOutput }
  | { status: Exclude<MediaProbe, 'available'> | 'unsaved'; output?: never };

type Attachment = ArchivedConversation['messages'][number]['attachments'][number];

/** The index lives only for the open reader. A key is scoped to its conversation. */
export function archiveMediaResolver(archive: ArchivedConversation,
  probe: (uri: string) => Promise<MediaProbe>,
  session?: { conversationId: string; entries: Record<string, string> },
  files: readonly ExtractedMediaFile[] = []) {
  const temporary = new Map<string, ExtractedMediaFile>();
  if (session?.conversationId === archive.id) {
    for (const file of files) {
      const key = session.entries[file.id];
      if (key) temporary.set(key, file);
    }
  }
  const equivalents = new Map<string, ArchivedOutput[]>();
  for (const message of archive.messages) {
    for (const { key, digest } of message.attachments) {
      const output = archive.saved[key];
      if (!output || output.deleted || !/^[a-f0-9]{64}$/i.test(digest)) continue;
      const group = equivalents.get(digest) ?? [];
      if (group.length < 4 && !group.some((entry) => entry.uri === output.uri)) group.push(output);
      equivalents.set(digest, group);
    }
  }

  return async ({ key, digest }: Attachment): Promise<MediaResolution> => {
    const saved = archive.saved[key];
    let failure: MediaResolution = { status: saved?.deleted ? 'deleted' : 'unsaved' };
    const candidates = [...(equivalents.get(digest) ?? [])].filter((item) => item.uri !== saved?.uri);
    if (saved && !saved.deleted) candidates.unshift(saved);
    const source = temporary.get(key);
    const temp = source && source.contentDigest === digest
      ? { uri: source.uri, filename: source.filename, mediaType: source.mediaType } : undefined;
    if (temp) candidates.push(temp);
    for (const output of candidates) {
      let status: MediaProbe = 'unsupported';
      if (output.uri.startsWith('content://') || (output === temp && output.uri.startsWith('file://'))) {
        try { status = await probe(output.uri); } catch { status = 'readError'; }
      }
      if (status === 'available') return { status: output === saved ? 'saved' : output === temp ? 'temporary' : 'alternate', output };
      if (output === saved || (!saved && output === temp && status !== 'deleted')) failure = { status };
    }
    return failure;
  };
}
