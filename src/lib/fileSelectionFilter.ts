import type { ExportHistoryItem, ExtractedMediaFile, FileSelectionFilter, FileSelectionFilterMemory } from '../types/media';
import { dayKeyAt, isValidDayKey } from './dateKeys';
import { getMediaSaveTime } from './mediaMetadata';

const maxFilterEntries = 24;
const maxChatKeyLength = 200;

export function normalizeSelectionFilters(value: unknown): FileSelectionFilterMemory {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const entries: [string, FileSelectionFilter][] = [];
  for (const [rawKey, raw] of Object.entries(value as Record<string, unknown>)) {
    const key = rawKey.trim();
    if (!key || key.length > maxChatKeyLength || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    const updatedAtIso = typeof record.updatedAtIso === 'string' && Number.isFinite(Date.parse(record.updatedAtIso))
      ? record.updatedAtIso : null;
    if (!updatedAtIso) continue;
    const from = isValidDayKey(record.from) ? record.from : '';
    const newest = typeof record.newest === 'boolean' ? record.newest : true;
    const lastExportDay = isValidDayKey(record.lastExportDay) ? record.lastExportDay : undefined;
    entries.push([key, { from, newest, ...(lastExportDay ? { lastExportDay } : {}), updatedAtIso }]);
  }
  entries.sort((a, b) => Date.parse(b[1].updatedAtIso) - Date.parse(a[1].updatedAtIso) || a[0].localeCompare(b[0]));
  return Object.fromEntries(entries.slice(0, maxFilterEntries));
}

export function selectionFilterKey(chatName: string | undefined): string {
  return (chatName ?? '').trim().slice(0, maxChatKeyLength);
}

export function selectionFilterFor(memory: FileSelectionFilterMemory, chatName: string | undefined): FileSelectionFilter | undefined {
  const key = selectionFilterKey(chatName);
  return key ? memory[key] : undefined;
}

export function withAppliedSelectionFilter(
  memory: FileSelectionFilterMemory, chatName: string | undefined, from: string, newest: boolean, nowIso: string
): FileSelectionFilterMemory {
  return writeFilter(memory, selectionFilterKey(chatName), {
    from: isValidDayKey(from) ? from : '', newest, updatedAtIso: nowIso
  });
}

export function withClearedSelectionFilter(
  memory: FileSelectionFilterMemory, chatName: string | undefined, nowIso: string
): FileSelectionFilterMemory {
  return withAppliedSelectionFilter(memory, chatName, '', true, nowIso);
}

export function withRecordedExport(
  memory: FileSelectionFilterMemory, chatName: string | undefined,
  values: { lastExportDay?: string | null; advanceFromTo?: string | null; nowIso: string }
): FileSelectionFilterMemory {
  const key = selectionFilterKey(chatName);
  if (!key) return memory;
  const previous = memory[key];
  const advance = isValidDayKey(values.advanceFromTo) ? values.advanceFromTo : '';
  const from = previous?.from && advance ? (previous.from > advance ? previous.from : advance) : previous?.from || advance;
  const lastExportDay = isValidDayKey(values.lastExportDay) ? values.lastExportDay : previous?.lastExportDay;
  return writeFilter(memory, key, { from, newest: previous?.newest ?? true, ...(lastExportDay ? { lastExportDay } : {}),
    updatedAtIso: values.nowIso });
}

export function latestMediaDayKey(
  files: readonly ExtractedMediaFile[], selectedIds: ReadonlySet<string> | readonly string[], deviceTimeZone: string
): string | null {
  const ids = new Set(selectedIds);
  let latest: string | null = null;
  for (const file of files) {
    if (!ids.has(file.id)) continue;
    const day = dayKeyAt(getMediaSaveTime(file), file.timeZone ?? deviceTimeZone);
    if (day && (!latest || day > latest)) latest = day;
  }
  return latest;
}

export function lastExportDayFromHistory(
  items: readonly ExportHistoryItem[], chatName: string | undefined, deviceTimeZone: string
): string | null {
  const key = selectionFilterKey(chatName);
  if (!key) return null;
  let latestTime = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    if (item.chatName !== key || item.counts.totalSaved <= 0) continue;
    const time = Date.parse(item.exportTimestampIso);
    if (Number.isFinite(time) && time > latestTime) latestTime = time;
  }
  return Number.isFinite(latestTime) ? dayKeyAt(latestTime, deviceTimeZone) : null;
}

type FilterWrite = Pick<FileSelectionFilter, 'from' | 'newest' | 'updatedAtIso'> & { lastExportDay?: string };

function writeFilter(memory: FileSelectionFilterMemory, key: string, next: FilterWrite): FileSelectionFilterMemory {
  if (!key) return memory;
  const previous = memory[key];
  const seed = { ...memory };
  const lastExportDay = next.lastExportDay ?? previous?.lastExportDay;
  const value: FileSelectionFilter = { from: next.from, newest: next.newest, ...(lastExportDay ? { lastExportDay } : {}),
    updatedAtIso: next.updatedAtIso };
  seed[key] = value;
  const entries = Object.entries(seed);
  if (entries.length <= maxFilterEntries) return seed;
  entries.sort((a, b) => Date.parse(b[1].updatedAtIso) - Date.parse(a[1].updatedAtIso) || a[0].localeCompare(b[0]));
  return Object.fromEntries(entries.slice(0, maxFilterEntries));
}
