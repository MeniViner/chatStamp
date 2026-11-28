import { describe, expect, it, vi } from 'vitest';
import { parseWhatsAppChatText } from '../src/lib/chatParser';
import { normalizeHistoryItem } from '../src/store/historyLogic';
import { completionPresentation } from '../src/screens/resultsLogic';
import { isMessageDateVerified } from '../src/lib/dateEvidence';
import { summarizeNativeSave } from '../src/services/pipelineService';
import type { SaveFileResult } from '../src/types/media';

vi.mock('../src/services/importService', () => ({ clearWorkingDirectory: vi.fn(async () => true) }));
vi.mock('../src/native/nativeMediaSaver', () => ({ saveMediaNative: vi.fn() }));

const line = '15/01/2025, 00:00 - Noa: photo.jpg (file attached)';
const archive = [{ id: 'one', filename: 'photo.jpg' }];
const known = { filename: 'photo.jpg', entryId: 'one', ok: true, outcome: 'saved' as const, mediaType: 'photo' as const,
  dateVerification: 'verified' as const, timestampSource: 'chat' as const, timeZone: 'Asia/Jerusalem', timeZoneAssumed: false,
  datePrecision: 'minute' as const, sourceDateKind: 'chat' as const, sourceIsTranscript: false, dateAmbiguous: false,
  sourceTranscriptPath: '_chat.txt', sourceClockText: '15/01/2025 00:00', messageIndex: 0, senderName: 'Noa',
  whatsAppDateIso: '2025-01-14T22:00:00.000Z', sourceDateIso: '2025-01-14T22:00:00.000Z',
  originalTimestampMillis: Date.parse('2025-01-14T22:00:00Z'), targetTimestampMillis: Date.parse('2025-01-14T22:00:00Z') };

async function outcome(overrides: Partial<SaveFileResult>) {
  const summary = await summarizeNativeSave({ mode: 'scoped-media-store', results: [{ ...known, ...overrides }] });
  return summary.dateCorrected;
}

describe('independent audit of date provenance across imports and persisted snapshots', () => {
  it('reconstructs the same wall clock seven hours apart in different explicitly selected zones', () => {
    const israel = parseWhatsAppChatText(line, archive, { timeZone: 'Asia/Jerusalem' });
    const ny = parseWhatsAppChatText(line, archive, { timeZone: 'America/New_York' });
    expect(israel.records[0].messageDateIso).toBe('2025-01-14T22:00:00.000Z');
    expect(ny.records[0].messageDateIso).toBe('2025-01-15T05:00:00.000Z');
    expect(ny.records[0].sourceClockText).toBe('15/01/2025 00:00');
    expect(ny.timeZoneAssumed).toBe(false);
  });
  it('can verify source-minute precision with ordering seconds but never the previous calendar day', async () => {
    const ordered = known.targetTimestampMillis + 3000, previousDay = known.targetTimestampMillis - 1000;
    expect(await outcome({ targetTimestampMillis: ordered, mediaStoreDateTaken: ordered, embeddedTimestampMillis: ordered })).toBe(1);
    expect(await outcome({ timestampSource: 'capture', targetTimestampMillis: previousDay,
      mediaStoreDateTaken: previousDay, embeddedTimestampMillis: previousDay })).toBe(0);
    expect(await outcome({ targetTimestampMillis: ordered, mediaStoreDateTaken: previousDay })).toBe(0);
    expect(await outcome({ targetTimestampMillis: ordered })).toBe(0);
  });
  it('preserves saved counts for detail-less legacy summaries without claiming verified message times', () => {
    const item = normalizeHistoryItem({ id: 'old', chatName: 'Test', outputFolderPath: 'Pictures', selectedSenders: [],
      exportTimestampIso: '2025-01-15T15:00:00Z', allFilesHadTimestampsFixed: true, saveMethod: 'termux-parity',
      counts: { totalSaved: 1, photos: 1, videos: 0, voice: 0, stickers: 0, documents: 0, cancelled: 0, failed: 0 } });
    expect(item.counts.totalSaved).toBe(1);
    expect(item.allFilesHadTimestampsFixed).toBe(false);
    expect(completionPresentation({ saved: 1, dateCorrected: 1, skipped: 0, failed: 0,
      dateCorrectionFailed: 0, mayShowImportTime: 0, cacheCleared: true })).toMatchObject({ savedCount: 1, dateVerifiedCount: 0 });
  });
  it('retains archived outputs without recertifying their old association when zone evidence is missing', async () => {
    const row: SaveFileResult = { filename: 'old.jpg', ok: true, outcome: 'saved', dateVerification: 'verified',
      targetTimestampMillis: known.targetTimestampMillis, whatsAppDateIso: known.whatsAppDateIso,
      timestampSource: 'chat', dateCorrectionVerified: true, galleryMaySortByImportTime: false };
    expect(isMessageDateVerified(row)).toBe(false);
    expect((await summarizeNativeSave({ mode: 'scoped-media-store', results: [row] })).dateCorrected).toBe(0);
  });
});
