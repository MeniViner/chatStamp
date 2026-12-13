import { create } from 'zustand';
import type { ExportHistoryItem } from '../types/media';
import { logger } from '../lib/logger';
import { atomicStore } from './jsonFileStorage';
import { createExportHistoryItem, normalizeHistoryItem, outputAddress } from './historyLogic';
import { deleteOutputFiles } from '../native/outputFiles';
import { HistoryRepository } from '../services/historyService';
import { recoverReferences } from '../lib/legacyReferences';
import { archiveImport, forgetArchivedOutputs, useConversationStore } from './conversationStore';
import { getChatStampNativeModule } from '../native/chatStampNativeModule';
import { buildConversationImport } from '../services/importService';
import { parseWhatsAppChatTextAsync } from '../lib/chatParser';

const repository = new HistoryRepository(atomicStore);

type HistoryState = {
  items: ExportHistoryItem[];
  loaded: boolean;
  loadHistory: () => Promise<void>;
  loadHistoryDetails: (id: string) => Promise<void>;
  addHistoryItem: (item: ExportHistoryItem) => Promise<void>;
  openLegacyConversation: (id: string) => Promise<string | undefined>;
  deleteHistoryItem: (id: string) => Promise<void>;
  deleteCreatedOutputs: (id: string) => Promise<{ deleted: number; failed: number }>;
  clearHistory: () => Promise<void>;
};

export const useHistoryStore = create<HistoryState>((set, get) => ({
  items: [],
  loaded: false,
  loadHistory: async () => {
    try {
      set({ items: await repository.load(), loaded: true });
    } catch (error) {
      logger.warn('historyLoadFailed', error);
      set({ items: [], loaded: true });
    }
  },
  loadHistoryDetails: async (id) => {
    const item = get().items.find((entry) => entry.id === id);
    if (!item || item.savedFiles || item.detailsMissing) return;
    const results = await repository.readDetails(id);
    set((state) => ({ items: state.items.map((entry) => entry.id === id
      ? normalizeHistoryItem({ ...entry, savedFiles: results ?? undefined, detailsMissing: results === null }) : entry) }));
  },
  addHistoryItem: async (item) => {
    await repository.save(item);
    set({ items: await repository.load() });
  },
  deleteHistoryItem: async (id) => {
    await repository.remove(id);
    set({ items: get().items.filter((item) => item.id !== id) });
  },
  openLegacyConversation: (id) => recoverOnce(id),
  deleteCreatedOutputs: async (id) => {
    let deletedUris: readonly string[] = [];
    const result = await repository.deleteCreatedOutputs(id, async (rows) => {
      const authorized = new Set(rows.map(outputAddress));
      deletedUris = (await deleteOutputFiles(rows)).filter((uri) => authorized.has(uri));
      return [...deletedUris];
    });
    await forgetArchivedOutputs(new Set(deletedUris));
    const rows = await repository.readDetails(id);
    set((state) => ({ items: state.items.map((entry) => entry.id === id
      ? { ...entry, savedFiles: rows ?? undefined, detailsMissing: rows === null } : entry) }));
    return result;
  },
  clearHistory: async () => {
    await repository.clear();
    set({ items: [] });
  }
}));

export { createExportHistoryItem };

const active = new Map<string, Promise<string | undefined>>();

function recoverOnce(id: string): Promise<string | undefined> {
  const pending = active.get(id);
  if (pending) return pending;
  const job = recover(id).finally(() => active.delete(id));
  active.set(id, job);
  return job;
}

async function recover(id: string): Promise<string | undefined> {
  const item = useHistoryStore.getState().items.find((entry) => entry.id === id);
  if (!item) return;
  const library = useConversationStore.getState();
  if (item.conversationId && library.items.some((entry) => entry.id === item.conversationId)) return item.conversationId;
  if (library.removed?.includes(item.conversationId ?? id) || library.removed?.includes(id)) return;
  const rows = item.savedFiles ?? await repository.readDetails(id) ?? [];
  const native = getChatStampNativeModule();
  for (const transcript of rows) {
    if (!transcript.ok || transcript.outputDeleted || !transcript.sourceIsTranscript ||
      !transcript.insertedUri?.startsWith('content://')) continue;
    const source = await native.readSavedTranscriptAsync(transcript.insertedUri).catch(() => null);
    if (!source?.text) continue;
    const { text, digest } = source;
    const parsed = await parseWhatsAppChatTextAsync(text, []);
    if (!parsed.preview.totalMessages) continue;
    const input = buildConversationImport(text, parsed, item.chatName, 'legacy-transcript', digest, []);
    input.sourceArchiveDigest = item.exportFingerprint;
    input.importedAt = item.exportTimestampIso;
    const outputs = await recoverReferences(input, rows, transcript, id, (uri) => native.canReadSourceAsync(uri));
    outputs.set('legacy-transcript', { uri: transcript.insertedUri,
      filename: transcript.displayName ?? transcript.filename, mediaType: 'document' });
    if (!useHistoryStore.getState().items.some((entry) => entry.id === id)) return;
    const session = await archiveImport(input, id, undefined, outputs, item.conversationId);
    const conversationId = session.conversationId;
    await repository.linkConversation(id, conversationId);
    useHistoryStore.setState((state) => ({ items: state.items.map((entry) =>
      entry.id === id ? { ...entry, conversationId } : entry) }));
    return conversationId;
  }
  return undefined;
}

let reconciliation: Promise<void> | undefined;
export function reconcileLegacyHistory() {
  return reconciliation ??= reconcile().finally(() => { reconciliation = undefined; });
}

async function reconcile() {
  const history = useHistoryStore.getState();
  const library = useConversationStore.getState();
  if (!history.loaded || !library.loaded) return;
  const known = new Set(library.items.map(({ id }) => id));
  const checkpoint = 'conversation-recovery-v1.json';
  const attempts = JSON.parse(await atomicStore.read(checkpoint) ?? '{}') as Record<string, number>;
  for (const { id, conversationId } of history.items) {
    if ((conversationId && known.has(conversationId)) || library.removed?.includes(conversationId ?? id)
      || (attempts[id] ?? 0) >= 2) continue;
    // Yield between records. A manual retry remains possible after grant restoration.
    await new Promise<void>((resolve) => setTimeout(resolve, 16));
    try {
      if (await recoverOnce(id)) continue;
    } catch (error) {
      logger.warn('conversationRecoveryFailed', error);
      continue;
    }
    attempts[id] = (attempts[id] ?? 0) + 1;
    await atomicStore.writeAtomic(checkpoint, JSON.stringify(attempts));
  }
}
