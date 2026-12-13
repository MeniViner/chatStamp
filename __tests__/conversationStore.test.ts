import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationImport } from '../src/lib/conversationArchive';
import type { CompletionSummary } from '../src/types/media';

const io = vi.hoisted(() => ({ files: new Map<string, string>(), write: vi.fn() }));

vi.mock('../src/store/jsonFileStorage', () => ({
  atomicStore: {
    read: async (name: string) => io.files.get(name) ?? null,
    list: async (prefix: string) => [...io.files.keys()].filter((name) => name.startsWith(prefix)),
    remove: async (name: string) => { io.files.delete(name); }
  },
  writeJsonFile: io.write
}));

const importedAt = '2026-11-15T12:20:00.000Z';
const originalTime = '2026-11-15T10:30:00.000Z';
const photoUri = 'content://media/external/downloads/1302';
const indexName = 'conversation-library-v1.json';

function fixture(name = 'Trip', body = 'Here are the tickets for Friday morning.'): ConversationImport {
  const clock = Date.parse(originalTime);
  return { name, importedAt, messages: [
    { clock: clock - 60_000, date: '15/11/2026', entry: { kind: 'message', key: 'a', time: '10:29',
      sender: 'Dana', body, omitted: false, startsRun: true } },
    { clock, date: '15/11/2026', entry: { kind: 'message', key: 'b', time: '10:30', sender: 'Noa',
      body: 'photo.jpg (file attached)\nכיתוב בעברית', attachment: 'photo.jpg', caption: 'כיתוב בעברית',
      omitted: false, startsRun: true }, attachments: [{ id: 'photo-entry', digest: 'b'.repeat(64) }] }
  ], extraFiles: [] };
}

function completion(uri = photoUri): CompletionSummary {
  return { saved: 1, skipped: 0, failed: 0, cancelled: 0, dateCorrected: 0, dateCorrectionFailed: 0,
    mayShowImportTime: 0, cacheCleared: true, results: [{ entryId: 'photo-entry', filename: 'photo.jpg',
      insertedUri: uri, outcome: 'saved', ok: true, dateCorrectionVerified: false, galleryMaySortByImportTime: false }] };
}

async function reopen() {
  vi.resetModules();
  const store = await import('../src/store/conversationStore');
  await store.useConversationStore.getState().load();
  return store;
}

describe('durable conversation repository', () => {
  beforeEach(() => {
    io.files.clear();
    io.write.mockReset().mockImplementation(async (name: string, value: unknown) => {
      io.files.set(name, JSON.stringify(value));
    });
  });

  it('reopens the transcript and resolves a native completion after restart and import-cache cleanup', async () => {
    const initial = await reopen();
    const session = await initial.archiveImport(fixture());
    await initial.confirmSelf(session.conversationId, 'Dana');
    await initial.prepareConversationExport('synthetic-native-save', session);

    const restarted = await reopen();
    expect(restarted.useConversationStore.getState()).toMatchObject({ confirmedName: 'Dana', items: [{ name: 'Trip' }] });
    await expect(restarted.persistConversationExport('synthetic-native-save', completion())).resolves.toBe(session.conversationId);
    await restarted.forgetConversationExport('synthetic-native-save');

    const final = await reopen();
    const archive = await final.loadArchive(session.conversationId);
    expect(archive).toMatchObject({ self: 'Dana', messages: [
      { entry: { body: 'Here are the tickets for Friday morning.' } },
      { entry: { caption: 'כיתוב בעברית' } }
    ], lastExportedMessageDate: originalTime, saved: { [session.entries['photo-entry']]: { uri: photoUri } } });
    expect(JSON.stringify(archive)).not.toContain('file:///');
    await expect(final.persistConversationExport('synthetic-native-save', completion())).resolves.toBeUndefined();
  });

  it('repairs an interrupted library-index write for an already known conversation', async () => {
    const initial = await reopen();
    const session = await initial.archiveImport(fixture());
    await initial.prepareConversationExport('interrupted-index', session);
    io.write.mockImplementation(async (name: string, value: unknown) => {
      if (name === indexName) throw new Error('NO_SPACE');
      io.files.set(name, JSON.stringify(value));
    });
    await expect(initial.persistConversationExport('interrupted-index', completion())).rejects.toThrow('NO_SPACE');
    io.write.mockImplementation(async (name: string, value: unknown) => { io.files.set(name, JSON.stringify(value)); });

    const recovered = await reopen();
    expect(recovered.useConversationStore.getState().items).toMatchObject([
      { id: session.conversationId, lastExportedMessageDate: originalTime }
    ]);
    expect(await recovered.loadArchive(session.conversationId)).toMatchObject({
      saved: { [session.entries['photo-entry']]: { uri: photoUri } }
    });
  });

  it('removes only references to outputs whose deletion was confirmed and preserves transcripts', async () => {
    const store = await reopen();
    const first = await store.archiveImport(fixture());
    const second = await store.archiveImport(fixture('Other chat', 'Grandma has her notes in the top drawer.'));
    expect(first.conversationId).not.toBe(second.conversationId);
    await store.prepareConversationExport('first', first);
    await store.prepareConversationExport('second', second);
    await store.persistConversationExport('first', completion());
    const unrelated = 'content://media/external/downloads/1370';
    await store.persistConversationExport('second', completion(unrelated));

    await store.forgetArchivedOutputs(new Set([photoUri]));
    expect(await store.loadArchive(first.conversationId)).toMatchObject({
      saved: {}, messages: [{ entry: { kind: 'message' } }, { entry: { attachment: 'photo.jpg' } }]
    });
    expect(await store.loadArchive(second.conversationId)).toMatchObject({
      saved: { [second.entries['photo-entry']]: { uri: unrelated } }
    });
  });
});

describe('recovery and write failures', () => {
  beforeEach(() => {
    io.files.clear();
    io.write.mockReset().mockImplementation(async (name: string, value: unknown) => {
      io.files.set(name, JSON.stringify(value));
    });
  });

  it('keeps both previous identity choices on failed commit', async () => {
    const store = await reopen();
    const { conversationId } = await store.archiveImport(fixture());
    await store.confirmSelf(conversationId, 'Dana');
    io.write.mockRejectedValueOnce(new Error('disk full'));
    await expect(store.confirmSelf(conversationId, 'Noa')).rejects.toThrow();
    const cold = await reopen();
    expect((await cold.loadArchive(conversationId))?.self).toBe('Dana');
    expect(cold.useConversationStore.getState().confirmedName).toBe('Dana');
  });

  it('links only proven legacy receipts, resumes before history linking and honors deletion', async () => {
    const { recoverReferences } = await import('../src/lib/legacyReferences');
    const input = { ...fixture(), sourceArchiveDigest: 'a'.repeat(64), transcriptDigest: 'd'.repeat(64) };
    const message = input.messages[1];
    if (message.entry.kind !== 'message') throw new Error('fixture');
    message.entry = { ...message.entry, messageIndex: 1 };
    delete message.attachments;
    const row = { ...completion().results![0], messageIndex: 1, senderName: 'Noa', sourceTranscriptPath: '_chat.txt' };
    const transcript = { ...row, sourceIsTranscript: true };
    for (const rows of [[row, row], [{ ...row, senderName: 'Dana' }], [{ ...row, outputDeleted: true }]]) {
      expect((await recoverReferences(input, rows, transcript, 'old', async () => true)).size).toBe(0);
    }
    const outputs = await recoverReferences(input, [row], transcript, 'old', async () => true);
    const initial = await reopen();
    const first = await initial.archiveImport(input, 'old', undefined, outputs);
    const cold = await reopen();
    const again = await cold.archiveImport(input, 'old', undefined, outputs);
    expect(again.conversationId).toBe(first.conversationId);
    const fresh = await cold.archiveImport({ ...fixture(), sourceArchiveDigest: input.sourceArchiveDigest,
      transcriptDigest: input.transcriptDigest }, undefined, async (output) => output.uri === photoUri);
    expect(fresh.previouslySavedIds).toEqual(['photo-entry']);
    const archive = await cold.loadArchive(first.conversationId);
    expect(archive?.messages).toHaveLength(2);
    expect(archive?.messages[1].attachments).toHaveLength(1);
    await cold.removeConversation(first.conversationId);
    await expect((await reopen()).archiveImport(input, 'old')).rejects.toThrow('Removed');
  });
});
