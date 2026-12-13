import { expect, it, vi } from 'vitest';
import { archiveMediaResolver } from '../src/lib/archiveMedia';
import type { ArchivedConversation } from '../src/lib/conversationArchive';
import type { ExtractedMediaFile } from '../src/types/media';

const digest = 'a'.repeat(64);
const photo = { key: 'photo', digest };
const saved = { filename: 'same.jpg', uri: 'content://downloads/1' };
const alternate = { filename: 'renamed.jpg', uri: 'content://documents/2' };
const archive: ArchivedConversation = {
  id: 'test', version: 1, transcriptDigests: [], name: 'Example', updatedAt: '', nextMessage: 2,
  messages: [{ entry: { kind: 'text', key: '1', body: '' }, attachments: [photo, { key: 'other', digest }] }],
  saved: { photo: saved }
};
const file: ExtractedMediaFile = {
  filename: 'same.jpg', normalizedFilename: 'same.jpg', contentDigest: digest, id: 'entry',
  uri: 'file:///cache/chatstamp/job/same.jpg', mediaType: 'photo'
};
const session = { conversationId: archive.id, entries: { entry: photo.key } };

it.each(['deleted', 'unsupported', 'revoked', 'corrupt', 'readError'] as const)('reports %s separately', async (status) => {
  expect(await archiveMediaResolver(archive, async () => status)(photo)).toEqual({ status });
});

it('probes again on open, preferring the saved receipt then a verified alternative', async () => {
  const probe = vi.fn(async () => 'available' as const);
  const resolve = archiveMediaResolver({ ...archive, saved: { photo: saved, other: alternate } }, probe, session, [file]);
  expect(await resolve(photo)).toEqual({ status: 'saved', output: saved });
  probe.mockRejectedValueOnce(new Error('gone'));
  expect(await resolve(photo)).toEqual({ status: 'alternate', output: alternate });
  expect(probe.mock.calls).toEqual([[saved.uri], [saved.uri], [alternate.uri]]);
});

it('accepts only a matching live session, key and digest, without changing durable metadata', async () => {
  const unsaved = { ...archive, saved: {} };
  const resolve = (id: string, contentDigest = digest) => archiveMediaResolver(unsaved, async () => 'available',
    { ...session, conversationId: id }, [{ ...file, contentDigest }])(photo);
  expect(await resolve('unrelated')).toEqual({ status: 'unsaved' });
  expect(await resolve(archive.id, 'b'.repeat(64))).toEqual({ status: 'unsaved' });
  expect(await resolve(archive.id)).toMatchObject({ status: 'temporary', output: { uri: file.uri } });
  expect(unsaved.saved).toEqual({});
});

it('does not substitute filenames, legacy receipt IDs, or deleted outputs', async () => {
  const probe = vi.fn(async () => 'available' as const);
  const resolve = archiveMediaResolver({ ...archive, saved: { photo: { ...saved, deleted: true }, other: saved } }, probe);
  expect(await resolve({ ...photo, digest: 'b'.repeat(64) })).toEqual({ status: 'deleted' });
  expect(await resolve({ key: 'never', digest: 'receipt:other' })).toEqual({ status: 'unsaved' });
  expect(probe).not.toHaveBeenCalled();
});
