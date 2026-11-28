import { verifiedMessageEvidence } from './fixtures/verifiedDate';
import { describe, expect, it, vi } from 'vitest';
import { runSavePipeline, summarizeNativeSave } from '../src/services/pipelineService';
import { saveMediaNative } from '../src/native/nativeMediaSaver';
import type { ExtractedMediaFile, MediaTypeSelection } from '../src/types/media';
import { defaultSettings } from '../src/store/settingsLogic';

vi.mock('../src/native/nativeMediaSaver', () => ({ saveMediaNative: vi.fn() }));
vi.mock('../src/services/importService', () => ({ clearWorkingDirectory: vi.fn(async () => true) }));

const photo: ExtractedMediaFile = {
  id: 'Photo/IMG.jpg:0', filename: 'IMG.jpg', normalizedFilename: 'img.jpg',
  uri: 'file:///cache/photo.jpg', mediaType: 'photo', dateSource: 'chat',
  timeZone: 'Asia/Jerusalem',
  matchedRecord: {
    id: '1', filename: 'IMG.jpg', normalizedFilename: 'img.jpg', sender: 'Dana',
    messageDateIso: '2019-02-15T08:30:00.000Z', rawLine: ''
  }
};
const selectedMediaTypes: MediaTypeSelection = {
  photo: true, video: true, voice: false, audio: false, sticker: false, gif: false, document: true, unknown: false
};
const archiveFingerprint = 'a'.repeat(64);
const photoSelection = {
  files: [photo], selectedSenders: ['Dana'], selectedMediaTypes, selectedFileIds: [photo.id], archiveFingerprint
};
const saved = {
  entryId: photo.id, filename: photo.filename, ok: true, mediaType: 'photo' as const,
  outcome: 'saved' as const, targetTimestampMillis: Date.parse('2019-02-15T08:30:00Z')
};

describe('scoped save pipeline', () => {
  it('does not count a modification-time match as restoration of the message date', async () => {
    vi.mocked(saveMediaNative).mockResolvedValue({
      mode: 'scoped-media-store',
      results: [{ ...saved, dateVerification: 'mtime-only', timestampSource: 'chat', filesystemTimestampFixed: true }]
    });
    const summary = await runSavePipeline(photoSelection);
    expect(summary).toMatchObject({ saved: 1, dateCorrected: 0, mayShowImportTime: 1 });
    expect(summary.results?.[0]).toMatchObject({ dateCorrectionVerified: false, galleryMaySortByImportTime: true });
  });

  it('preserves and distinguishes a verified capture date from the requested chat date', async () => {
    vi.mocked(saveMediaNative).mockResolvedValue({
      mode: 'scoped-media-store',
      results: [{ ...saved, dateVerification: 'verified', timestampSource: 'capture', targetTimestampMillis: saved.targetTimestampMillis + 86_400_000 }]
    });
    const summary = await runSavePipeline(photoSelection);
    expect(summary).toMatchObject({ saved: 1, dateCorrected: 0, dateCorrectionFailed: 0, mayShowImportTime: 0 });
  });

  it('forwards an older explicit message-date false without replacing it with the new true default', async () => {
    vi.mocked(saveMediaNative).mockResolvedValue({ mode: 'scoped-media-store', results: [{ ...saved, dateVerification: 'unverified' }] });
    await runSavePipeline({ ...photoSelection, settings: { ...defaultSettings, alwaysUseMessageDate: false } });
    expect(saveMediaNative).toHaveBeenLastCalledWith(expect.any(Array), expect.objectContaining({ alwaysUseMessageDate: false }), undefined);
  });

  it('keeps the selected same-minute ordering offset verified in the live save and native snapshot', async () => {
    const adjusted = { ...photo, saveDateIso: '2019-02-15T08:30:03.000Z' };
    const readback = { ...saved, ...verifiedMessageEvidence(photo.matchedRecord!.messageDateIso),
      targetTimestampMillis: saved.targetTimestampMillis + 3000, mediaStoreDateTaken: saved.targetTimestampMillis + 3000,
      embeddedTimestampMillis: saved.targetTimestampMillis + 3000,
      originalTimestampMillis: saved.targetTimestampMillis + 3000, whatsAppDateIso: photo.matchedRecord!.messageDateIso,
      timestampSource: 'chat' as const, dateVerification: 'verified' as const };
    vi.mocked(saveMediaNative).mockResolvedValue({ mode: 'scoped-media-store', results: [readback] });
    const live = await runSavePipeline({ ...photoSelection, files: [adjusted] });
    const restored = await summarizeNativeSave({ mode: 'scoped-media-store', results: [readback] });
    expect(live.dateCorrected).toBe(1);
    expect(restored.dateCorrected).toBe(1);
  });

  it('never upgrades an ambiguous chat date after restoring native completion', async () => {
    const summary = await summarizeNativeSave({ mode: 'scoped-media-store', results: [{ ...saved,
      timestampSource: 'chat', dateVerification: 'verified', originalTimestampMillis: saved.targetTimestampMillis,
      whatsAppDateIso: photo.matchedRecord!.messageDateIso, dateAmbiguous: true }] });
    expect(summary.dateCorrected).toBe(0);
  });

  it('sends undated selected documents to the native saver with a stable archive and entry identity', async () => {
    const document: ExtractedMediaFile = { ...photo, id: 'note', filename: 'notes.txt', mediaType: 'document',
      matchedRecord: { ...photo.matchedRecord!, messageDateIso: 'invalid' }, dateSource: 'none' };
    vi.mocked(saveMediaNative).mockResolvedValue({
      mode: 'scoped-media-store',
      results: [{ ...saved, entryId: document.id, mediaType: 'document', dateVerification: 'unverified', targetTimestampMillis: null }]
    });
    const summary = await runSavePipeline({ ...photoSelection, files: [document], selectedFileIds: [document.id] });
    expect(saveMediaNative).toHaveBeenLastCalledWith(
      [expect.objectContaining({ entryId: document.id, timestampMillis: undefined, mimeType: 'text/plain' })],
      expect.objectContaining({ archiveFingerprint, alwaysUseMessageDate: true, duplicateHandling: 'skip-existing' }),
      undefined
    );
    expect(summary).toMatchObject({ saved: 1, failed: 0, dateCorrected: 0 });
  });
});

describe('date provenance across completion and native recovery', () => {
  it('keeps the same assumed-zone evidence and withholds message verification on both paths', async () => {
    const file = { ...photo, timeZoneAssumed: true, datePrecision: 'minute' as const,
      matchedRecord: { ...photo.matchedRecord!, messageIndex: 7 } };
    const evidence = { timeZone: 'Asia/Jerusalem', timeZoneAssumed: true, datePrecision: 'minute' as const,
      sourceDateIso: file.matchedRecord.messageDateIso, messageIndex: 7, senderName: 'Dana' };
    const result = { ...saved, ...evidence, dateVerification: 'verified' as const,
      timestampSource: 'chat' as const, originalTimestampMillis: saved.targetTimestampMillis, whatsAppDateIso: evidence.sourceDateIso };
    vi.mocked(saveMediaNative).mockResolvedValue({ mode: 'scoped-media-store', results: [result] });
    const live = await runSavePipeline({ ...photoSelection, files: [file] });
    const restored = await summarizeNativeSave({ mode: 'scoped-media-store', results: [result] });
    expect(saveMediaNative).toHaveBeenLastCalledWith([expect.objectContaining(evidence)], expect.any(Object), undefined);
    for (const completion of [live, restored]) {
      expect(completion.dateCorrected).toBe(0);
      expect(completion.results?.[0]).toMatchObject({ ...evidence, dateCorrectionVerified: false });
    }
  });

  it('keeps original evidence of a skipped file after a corrected reimport', async () => {
    const oldDate = '2019-02-14T08:30:00.000Z';
    const oldResult = { ...saved, outcome: 'skipped' as const, dateVerification: 'verified' as const,
      timestampSource: 'chat' as const, sourceDateIso: oldDate, whatsAppDateIso: oldDate, senderName: 'Old sender',
      originalTimestampMillis: Date.parse(oldDate), targetTimestampMillis: Date.parse(oldDate) };
    vi.mocked(saveMediaNative).mockResolvedValue({ mode: 'scoped-media-store', results: [oldResult] });
    const summary = await runSavePipeline(photoSelection);
    expect(summary.results?.[0]).toMatchObject({ whatsAppDateIso: oldDate, senderName: 'Old sender', dateCorrectionVerified: false });
  });
});
