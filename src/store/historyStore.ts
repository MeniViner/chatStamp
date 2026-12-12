import { create } from 'zustand';
import type { ExportHistoryItem } from '../types/media';
import { logger } from '../lib/logger';
import { atomicStore } from './jsonFileStorage';
import { createExportHistoryItem, normalizeHistoryItem, outputAddress } from './historyLogic';
import { deleteOutputFiles } from '../native/outputFiles';
import { HistoryRepository } from '../services/historyService';
import { archiveImport, forgetArchivedOutputs } from './conversationStore';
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
  openLegacyConversation: async (id) => {
    const item = get().items.find((entry) => entry.id === id);
    if (!item || item.conversationId) return item?.conversationId;
    const rows = item.savedFiles ?? await repository.readDetails(id);
    const transcripts = (rows ?? []).filter((row) => row.ok && !row.outputDeleted && row.sourceIsTranscript && row.insertedUri);
    for (const transcript of transcripts) {
      const text = await getChatStampNativeModule().readSavedTranscriptAsync(transcript.insertedUri!).catch(() => null);
      if (!text) continue;
      const parsed = await parseWhatsAppChatTextAsync(text, []);
      if (!parsed.preview.totalMessages) continue;
      const session = await archiveImport(buildConversationImport(text, parsed, item.chatName, '', undefined, []), item.id);
      await repository.linkConversation(id, session.conversationId);
      set({ items: await repository.load() });
      return session.conversationId;
    }
    return undefined;
  },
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
