import { create } from 'zustand';
import { conversationAnchors, conversationMatchScore, mergeConversation, recordExport, type ArchivedConversation, type ArchivedOutput, type ConversationImport } from '../lib/conversationArchive';
import type { CompletionSummary } from '../types/media';
import { createOperationId } from '../lib/operationProgress';
import { atomicStore, writeJsonFile } from './jsonFileStorage';

type Summary = Pick<ArchivedConversation, 'id' | 'name' | 'updatedAt' | 'lastExportedMessageDate'> & { messageClock?: number; preview?: string };
export type ConversationSession = { conversationId: string; entries: Record<string, string> };
const prefix = 'conversation-v1-';
const metadata = 'conversation-library-v1.json';
const archiveName = (id: string) => `${prefix}${id}.json`;
const operationName = (id: string) => `conversation-export-${id}.json`;
const validId = (id: string) => /^[a-zA-Z0-9-]{1,145}$/.test(id);

async function readArchive(id: string): Promise<ArchivedConversation | undefined> {
  if (!validId(id)) return;
  const raw = await atomicStore.read(archiveName(id));
  if (!raw) return;
  let value: ArchivedConversation;
  try { value = JSON.parse(raw) as ArchivedConversation; } catch { return; }
  if (!value || value.version !== 1 || value.id !== id || !Array.isArray(value.messages)) return;
  return value;
}

type LibraryIndex = { items: Summary[]; confirmedName?: string; identities?: Record<string, string>; removed?: string[] };

function summarize({ id, name, updatedAt, lastExportedMessageDate, messages }: ArchivedConversation): Summary {
  const latest = messages[messages.length - 1];
  const entry = latest?.entry;
  const text = entry?.kind === 'message' && !entry.omitted ? entry.caption ?? entry.attachment ?? entry.body : undefined;
  const preview = text ? Array.from(text.slice(0, 160).replace(/\s+/g, ' ').trim()).slice(0, 64).join('') : undefined;
  return { id, name, updatedAt, lastExportedMessageDate, messageClock: latest?.clock, preview };
}

function byActivity(a: Summary, b: Summary) {
  return (b.messageClock ?? Date.parse(b.updatedAt)) - (a.messageClock ?? Date.parse(a.updatedAt))
    || a.id.localeCompare(b.id);
}

let pending: Promise<unknown> = Promise.resolve();

function serial<T>(action: () => Promise<T>): Promise<T> {
  const task = pending.then(action);
  pending = task.catch(() => undefined);
  return task;
}

async function readIndex(): Promise<LibraryIndex> {
  const raw = await atomicStore.read(metadata);
  return raw ? JSON.parse(raw) as LibraryIndex : { items: [] };
}

async function saveArchive(conversation: ArchivedConversation) {
  const index = await readIndex();
  await writeJsonFile(archiveName(conversation.id), conversation);
  index.items = [summarize(conversation), ...index.items.filter((item) => item.id !== conversation.id)]
    .sort(byActivity);
  await writeJsonFile(metadata, index);
  useConversationStore.setState(index);
}

export const useConversationStore = create<LibraryIndex & { loaded: boolean; load: () => Promise<void> }>((set) => ({
  items: [], loaded: false,
  load: () => serial(async () => {
    const index = await readIndex();
    // Show the last committed summaries while repairing interrupted updates one archive at a time.
    if (index.items.length) set(index);
    const files = (await atomicStore.list(prefix)).filter((name) => name.endsWith('.json'));
    const ids = new Set(files.map((name) => name.slice(prefix.length, -5)));
    const items: Summary[] = [];
    for (const id of ids) {
      if (index.removed?.includes(id)) {
        await atomicStore.remove(archiveName(id));
        continue;
      }
      const archive = await readArchive(id);
      if (archive) items.push(summarize(archive));
    }
    items.sort(byActivity);
    if (JSON.stringify(items) !== JSON.stringify(index.items)) await writeJsonFile(metadata, { ...index, items });
    set({ ...index, items, loaded: true });
  })
}));

export function archiveImport(input: ConversationImport, legacyId?: string, verifyOutput?: (output: ArchivedOutput) => Promise<boolean>, legacyOutputs?: Map<string, ArchivedOutput>, priorId?: string): Promise<ConversationSession & { previouslySavedIds: string[] }> {
  return serial(async () => {
    if (legacyId) {
      const removed = (await readIndex()).removed ?? [];
      if (removed.includes(legacyId) || (priorId && removed.includes(priorId))) throw new Error('Removed conversation');
    }
    const anchors = conversationAnchors(input.messages);
    let strongest = 0;
    let selected: ArchivedConversation | undefined;
    for (const path of await atomicStore.list(prefix)) {
      if (!path.endsWith('.json')) continue;
      const archive = await readArchive(path.slice(prefix.length, -5));
      if (!archive) continue;
      if (legacyId && archive.legacyIds?.includes(legacyId)) {
        selected = archive;
        break;
      }
      const score = conversationMatchScore(archive, input, anchors);
      if (!score) continue;
      if (score > strongest) {
        strongest = score;
        selected = archive;
      } else if (score === strongest) selected = undefined;
    }
    const migratedId = legacyId && validId(legacyId) ? legacyId : undefined;
    const sameRecord = migratedId ? await readArchive(migratedId) : undefined;
    const { conversation, entries } = mergeConversation(sameRecord ?? selected,
      input, migratedId ?? createOperationId('import'));
    if (legacyId) {
      conversation.legacyIds = [...new Set([...(conversation.legacyIds ?? []), legacyId])];
      for (const [id, output] of legacyOutputs ?? []) {
        const key = entries[id];
        if (key && !conversation.saved[key]) conversation.saved[key] = output;
      }
    }
    await saveArchive(conversation);
    const previouslySavedIds: string[] = [];
    const known = Object.keys(entries).filter((id) => Object.prototype.hasOwnProperty.call(conversation.saved, entries[id]) && !conversation.saved[entries[id]].deleted);
    for (let offset = 0; offset < known.length; offset += 8) {
      const batch = known.slice(offset, offset + 8);
      const readable = await Promise.all(batch.map((id) => verifyOutput?.(conversation.saved[entries[id]]).catch(() => false) ?? true));
      previouslySavedIds.push(...batch.filter((_, index) => readable[index]));
    }
    return { conversationId: conversation.id, entries, previouslySavedIds };
  });
}

export async function loadArchive(id: string) {
  const archive = await readArchive(id);
  if (!archive) return;
  const selected = (await readIndex()).identities?.[id];
  return typeof selected === 'string' ? { ...archive, self: selected } : archive;
}

export async function prepareConversationExport(operationId: string, session?: ConversationSession): Promise<void> {
  if (session) await writeJsonFile(operationName(operationId), session);
}

export function persistConversationExport(operationId: string, completion: CompletionSummary): Promise<string | undefined> {
  return serial(async () => {
    const raw = await atomicStore.read(operationName(operationId));
    if (!raw) return;
    const session = JSON.parse(raw) as ConversationSession;
    const archive = await readArchive(session.conversationId);
    if (!archive) return;
    await saveArchive(recordExport(archive, session.entries, completion));
    return archive.id;
  });
}

export async function forgetConversationExport(operationId: string): Promise<void> {
  await atomicStore.remove(operationName(operationId));
}

export function confirmSelf(conversationId: string, name: string): Promise<void> {
  return serial(async () => {
    const archive = await readArchive(conversationId);
    if (!archive) throw new Error('Missing archive');
    const index = await readIndex();
    index.identities = { ...index.identities, [conversationId]: name };
    index.confirmedName = name;
    await writeJsonFile(metadata, index);
    useConversationStore.setState(index);
  });
}

export function removeConversation(id: string): Promise<void> {
  return serial(async () => {
    const index = await readIndex();
    const archive = await readArchive(id);
    index.removed = [...new Set([...(index.removed ?? []), id, ...(archive?.legacyIds ?? [])])];
    if (index.identities) delete index.identities[id];
    await writeJsonFile(metadata, index);
    await atomicStore.remove(archiveName(id));
    index.items = index.items.filter((item) => item.id !== id);
    await writeJsonFile(metadata, index);
    useConversationStore.setState(index);
  });
}

export function forgetArchivedOutputs(deleted: ReadonlySet<string>): Promise<void> {
  return serial(async () => {
    if (!deleted.size) return;
    for (const { id } of (await readIndex()).items) {
      const archive = await readArchive(id);
      if (!archive) continue;
      let changed = false;
      for (const [key, output] of Object.entries(archive.saved)) {
        if (!deleted.has(output.uri)) continue;
        archive.saved[key] = { ...output, uri: '', deleted: true };
        changed = true;
      }
      if (changed) await saveArchive(archive);
    }
  });
}
