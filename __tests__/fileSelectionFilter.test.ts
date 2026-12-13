import { describe, expect, it } from 'vitest';
import type { ExportHistoryItem, ExtractedMediaFile, FileSelectionFilterMemory } from '../src/types/media';
import { addDaysToDayKey, dayKeyAt, formatDayKey, isValidDayKey, todayDayKey } from '../src/lib/dateKeys';
import {
  lastExportDayFromHistory,
  latestMediaDayKey,
  normalizeSelectionFilters,
  selectionFilterFor,
  selectionFilterKey,
  withAppliedSelectionFilter,
  withClearedSelectionFilter,
  withRecordedExport
} from '../src/lib/fileSelectionFilter';

const nowIso = '2026-12-11T10:00:00.000Z';

const filter = (overrides: Partial<FileSelectionFilterMemory[string]> = {}): FileSelectionFilterMemory[string] => ({
  from: '2026-11-01', newest: true, updatedAtIso: nowIso, ...overrides
});

function media(id: string, dateIso: string | undefined, timeZone?: string): ExtractedMediaFile {
  return { id, filename: `${id}.jpg`, normalizedFilename: id, uri: `file:///${id}`, mediaType: 'photo',
    ...(dateIso ? { dateIso } : {}), ...(timeZone ? { timeZone } : {}) };
}

describe('persisted day keys', () => {
  it('accepts real calendar days and rejects impossible or malformed values', () => {
    expect(isValidDayKey('2024-02-29')).toBe(true);
    expect(isValidDayKey('2026-12-11')).toBe(true);
    expect(isValidDayKey('2023-02-29')).toBe(false);
    expect(isValidDayKey('2026-02-31')).toBe(false);
    expect(isValidDayKey('2026-1-01')).toBe(false);
    expect(isValidDayKey('')).toBe(false);
    expect(isValidDayKey(undefined)).toBe(false);
  });

  it('moves by calendar day without daylight-saving drift', () => {
    expect(addDaysToDayKey('2026-03-27', 1)).toBe('2026-03-28');
    expect(addDaysToDayKey('2026-03-29', -1)).toBe('2026-03-28');
    expect(addDaysToDayKey('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDaysToDayKey('2026-02-31', 1)).toBeNull();
  });

  it('uses the requested zone for today and a stable UTC noon for display', () => {
    const instant = new Date('2026-12-11T22:30:00.000Z');
    expect(todayDayKey(instant, 'Asia/Jerusalem')).toBe('2026-12-12');
    expect(todayDayKey(instant, 'UTC')).toBe('2026-12-11');
    expect(dayKeyAt(instant.getTime(), 'Asia/Jerusalem')).toBe('2026-12-12');
    expect(formatDayKey('2026-12-11', 'en')).toContain('2026');
    expect(formatDayKey('2026-12-11', 'en')).not.toBe('2026-12-11');
    expect(formatDayKey('bad', 'en')).toBe('bad');
  });
});

describe('selection filter memory normalization', () => {
  it('keeps valid per-chat records and drops malformed ones', () => {
    const memory = normalizeSelectionFilters({
      Chat: { from: '2026-11-01', newest: false, lastExportDay: '2026-12-04', updatedAtIso: nowIso },
      ' Other ': { from: '2026-11-02', newest: true, updatedAtIso: '2026-12-10T10:00:00.000Z' },
      empty: { from: '', newest: true, updatedAtIso: nowIso },
      badDay: { from: '2026-02-31', newest: false, updatedAtIso: nowIso },
      badDate: { from: '2026-11-01', newest: true, updatedAtIso: 'yesterday' },
      notAnObject: 'x',
      '': { from: '2026-11-01', newest: false, updatedAtIso: nowIso }
    });
    expect(memory.Chat).toEqual({ from: '2026-11-01', newest: false, lastExportDay: '2026-12-04', updatedAtIso: nowIso });
    expect(memory.Other).toEqual({ from: '2026-11-02', newest: true, updatedAtIso: '2026-12-10T10:00:00.000Z' });
    expect(memory.empty).toEqual({ from: '', newest: true, updatedAtIso: nowIso });
    expect(memory.badDay).toMatchObject({ from: '', newest: false });
    expect(memory.badDate).toBeUndefined();
    expect(memory.notAnObject).toBeUndefined();
    expect(Object.keys(memory)).not.toContain(' Other ');
  });

  it('caps the remembered chats by most recent update', () => {
    const value = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`Chat ${index}`, {
      from: '2026-11-01', newest: true, updatedAtIso: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString()
    }]));
    const memory = normalizeSelectionFilters(value);
    expect(Object.keys(memory)).toHaveLength(24);
    expect(memory['Chat 29']).toBeDefined();
    expect(memory['Chat 0']).toBeUndefined();
  });
});

describe('applied filters and export cutoffs', () => {
  it('reads a trimmed chat key and applies a start date while preserving the export day', () => {
    const memory = { Chat: filter({ lastExportDay: '2026-12-04' }) };
    expect(selectionFilterKey('  Chat  ')).toBe('Chat');
    expect(selectionFilterFor(memory, ' Chat ')).toEqual(memory.Chat);
    expect(selectionFilterFor(memory, 'Other')).toBeUndefined();
    const applied = withAppliedSelectionFilter(memory, 'Chat', '2026-11-20', false, '2026-12-11T11:00:00.000Z');
    expect(applied.Chat).toEqual({ from: '2026-11-20', newest: false, lastExportDay: '2026-12-04',
      updatedAtIso: '2026-12-11T11:00:00.000Z' });
  });

  it('clears the active filter without forgetting the last export and stores the explicit clear', () => {
    const cleared = withClearedSelectionFilter({ Chat: filter({ lastExportDay: '2026-12-04' }) }, 'Chat', nowIso);
    expect(cleared.Chat).toEqual({ from: '', newest: true, lastExportDay: '2026-12-04', updatedAtIso: nowIso });
    expect(withClearedSelectionFilter({ Chat: filter() }, 'Chat', nowIso)).toEqual({
      Chat: { from: '', newest: true, updatedAtIso: nowIso }
    });
  });

  it('advances the cutoff only forward and records the export day even after a partial save', () => {
    const advanced = withRecordedExport({ Chat: filter({ from: '2026-11-01' }) }, 'Chat', {
      lastExportDay: '2026-12-11', advanceFromTo: '2026-12-10', nowIso
    });
    expect(advanced.Chat).toMatchObject({ from: '2026-12-10', lastExportDay: '2026-12-11' });
    const partial = withRecordedExport(advanced, 'Chat', { lastExportDay: '2026-12-12', advanceFromTo: null, nowIso });
    expect(partial.Chat).toMatchObject({ from: '2026-12-10', lastExportDay: '2026-12-12' });
    const regressed = withRecordedExport(advanced, 'Chat', { lastExportDay: '2026-12-13', advanceFromTo: '2026-12-01', nowIso });
    expect(regressed.Chat.from).toBe('2026-12-10');
  });

  it('keeps a remembered date when the next export day is unknown', () => {
    const memory = withRecordedExport({ Chat: filter({ lastExportDay: '2026-12-04' }) }, 'Chat', {
      lastExportDay: null, advanceFromTo: null, nowIso
    });
    expect(memory.Chat).toEqual({ from: '2026-11-01', newest: true, lastExportDay: '2026-12-04', updatedAtIso: nowIso });
  });

  it('uses each file zone and only the selected IDs for the newest exported day', () => {
    const files = [
      media('early', '2026-12-09T22:30:00.000Z', 'UTC'),
      media('late', '2026-12-10T10:00:00.000Z', 'Asia/Jerusalem'),
      media('next-zone', '2026-12-10T22:30:00.000Z', 'Pacific/Kiritimati'),
      media('undated', undefined),
      media('unselected', '2026-12-11T23:00:00.000Z', 'UTC')
    ];
    expect(latestMediaDayKey(files, new Set(['early', 'late', 'next-zone', 'undated']), 'UTC')).toBe('2026-12-11');
    expect(latestMediaDayKey(files, new Set(['early']), 'UTC')).toBe('2026-12-09');
    expect(latestMediaDayKey(files, new Set(['undated']), 'UTC')).toBeNull();
  });
});

describe('history fallback for returning chats', () => {
  const history = (chatName: string, exportTimestampIso: string, totalSaved: number, id = `${chatName}-${exportTimestampIso}`): ExportHistoryItem => ({
    id, chatName, exportTimestampIso, outputFolderPath: '/output', selectedSenders: [],
    counts: { totalSaved, photos: totalSaved, videos: 0, voice: 0, stickers: 0, documents: 0, failed: 0 },
    saveMethod: 'scoped-media-store', allFilesHadTimestampsFixed: true
  });

  it('returns the local day of the newest saved export for the same chat', () => {
    const items = [
      history('Chat', '2026-11-01T10:00:00.000Z', 3),
      history('Chat', '2026-12-04T22:30:00.000Z', 2),
      history('Other', '2026-12-10T10:00:00.000Z', 5),
      history('Chat', '2026-12-11T10:00:00.000Z', 0)
    ];
    expect(lastExportDayFromHistory(items, ' Chat ', 'UTC')).toBe('2026-12-04');
    expect(lastExportDayFromHistory(items, 'Chat', 'Asia/Jerusalem')).toBe('2026-12-05');
    expect(lastExportDayFromHistory([], 'Chat', 'UTC')).toBeNull();
    expect(lastExportDayFromHistory(items, 'Other', 'UTC')).toBe('2026-12-10');
  });
});
