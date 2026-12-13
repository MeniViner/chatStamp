import { describe, expect, it } from 'vitest';
import { defaultSettings, mergeSettings } from '../src/store/settingsLogic';
import { createExportHistoryItem, normalizeHistoryItem } from '../src/store/historyLogic';
import type { CompletionSummary, ExportHistoryItem, ExtractedMediaFile, MediaTypeSelection } from '../src/types/media';

const selectedTypes: MediaTypeSelection = {
  photo: true,
  video: true,
  voice: true,
  audio: false,
  sticker: true,
  gif: false,
  document: true,
  unknown: false
};

function file(id: string, mediaType: ExtractedMediaFile['mediaType']): ExtractedMediaFile {
  return {
    id,
    filename: `${id}.jpg`,
    normalizedFilename: id,
    uri: `file:///${id}`,
    mediaType,
    matchedRecord: { id: `r-${id}`, filename: id, normalizedFilename: id, sender: 'Dana', messageDateIso: '2026-05-02T10:00:00.000Z', rawLine: '' }
  };
}

describe('settings and history helpers', () => {
  it('creates timestamped export subfolders for a fresh install', () => {
    expect(defaultSettings.outputOrganization.createExportTimestampFolder).toBe(true);
    expect(mergeSettings(null).outputOrganization.createExportTimestampFolder).toBe(true);
  });

  it.each([false, true])('preserves a persisted timestamp-folder choice of %s during upgrade', (createExportTimestampFolder) => {
    const persisted = {
      mode: 'by-sender-and-type' as const,
      duplicateHandling: 'replace-existing' as const,
      createExportTimestampFolder
    };
    expect(mergeSettings({ outputOrganization: persisted }).outputOrganization).toEqual(persisted);
  });

  it('merges persisted settings with current defaults', () => {
    const merged = mergeSettings({ appearance: 'dark', outputOrganization: { mode: 'by-type' } as never });
    expect(merged.appearance).toBe('dark');
    expect(merged.developerMode).toBe(false);
    expect(merged.onboardingCompleted).toBe(false);
    expect(merged.baseFolder).toBe(defaultSettings.baseFolder);
    expect(merged.outputOrganization.mode).toBe('by-type');
    expect(merged.outputOrganization.createExportTimestampFolder).toBe(true);
    expect(merged.outputOrganization.duplicateHandling).toBe('skip-existing');
    expect(merged.alwaysUseMessageDate).toBe(true);
    expect(mergeSettings({ alwaysUseMessageDate: true }).alwaysUseMessageDate).toBe(true);
    expect(mergeSettings({ alwaysUseMessageDate: false }).alwaysUseMessageDate).toBe(false);
  });

  it('persists developer mode as an explicit opt-in', () => {
    expect(mergeSettings({ developerMode: true }).developerMode).toBe(true);
    expect(defaultSettings.developerMode).toBe(false);
  });

  it('normalizes remembered start-date filters and keeps explicit clears', () => {
    const merged = mergeSettings({ selectionFilters: {
      Chat: { from: '2026-11-01', newest: false, lastExportDay: '2026-12-04', updatedAtIso: '2026-12-10T10:00:00.000Z' },
      cleared: { from: '', newest: true, updatedAtIso: '2026-12-10T10:00:00.000Z' },
      invalid: { from: '2026-02-31', newest: true, updatedAtIso: 'not-a-date' }
    } as never });
    expect(merged.selectionFilters).toEqual({
      Chat: { from: '2026-11-01', newest: false, lastExportDay: '2026-12-04', updatedAtIso: '2026-12-10T10:00:00.000Z' },
      cleared: { from: '', newest: true, updatedAtIso: '2026-12-10T10:00:00.000Z' }
    });
    expect(defaultSettings.selectionFilters).toEqual({});
    expect(mergeSettings({}).selectionFilters).toEqual({});
  });

  it('updates the built-in output root for existing default settings', () => {
    const legacy = '/storage/emulated/0/Pictures/chatStamp';
    expect(mergeSettings({ baseFolder: legacy }).baseFolder).toBe('/storage/emulated/0/Download/ChatStamp');
    expect(mergeSettings({ baseFolder: legacy, useDefaultFolder: false }).baseFolder).toBe(legacy);
  });

  it('maps legacy organization flags to the new explicit modes', () => {
    expect(
      mergeSettings({ outputOrganization: { includeSenderNameInFolders: true, groupByTypeMode: 'everything-separate-by-type' } as never }).outputOrganization.mode
    ).toBe('by-sender-and-type');
    expect(
      mergeSettings({ outputOrganization: { includeSenderNameInFolders: false, groupByTypeMode: 'everything-together' } as never }).outputOrganization.mode
    ).toBe('all-in-one');
  });

  it('preserves custom folder and language preferences when settings are reloaded', () => {
    const merged = mergeSettings({
      saveDestinationMode: 'custom-folder',
      onboardingCompleted: true,
      customFolder: {
        treeUri: 'content://tree/primary:Documents',
        displayName: 'Documents',
        persistedPermission: true,
        readablePathLabel: 'Internal storage/Documents'
      },
      languagePreference: 'he'
    });

    expect(merged.saveDestinationMode).toBe('custom-folder');
    expect(merged.onboardingCompleted).toBe(true);
    expect(merged.customFolder?.treeUri).toContain('content://tree/');
    expect(merged.languagePreference).toBe('he');
  });

  it('creates history records without message contents', () => {
    const completion: CompletionSummary = {
      saved: 3,
      skipped: 0,
      failed: 1,
      filesystemTimestampFixed: 3,
      dateCorrected: 3,
      dateCorrectionFailed: 0,
      mayShowImportTime: 0,
      cacheCleared: true
    };
    const item = createExportHistoryItem({
      completion,
      files: [file('p', 'photo'), file('v', 'video'), file('voice', 'voice'), file('doc', 'document')],
      selectedFileIds: ['p', 'v', 'voice', 'doc'],
      selectedMediaTypes: selectedTypes,
      selectedSenders: ['Dana'],
      chatName: 'Chat',
      outputFolderPath: '/storage/emulated/0/Pictures/chatStamp/Chat',
      now: new Date('2026-05-02T12:00:00.000Z')
    });

    expect(item.counts.totalSaved).toBe(3);
    expect(item.counts.photos).toBe(1);
    expect(item.counts.voice).toBe(1);
    expect(JSON.stringify(item)).not.toContain('rawLine');
  });

  it('keeps legacy history usable with or without old provider URIs', () => {
    const common = { ok: true, dateCorrectionVerified: false, galleryMaySortByImportTime: true };
    const item: ExportHistoryItem = {
      id: 'legacy', chatName: 'Chat', exportTimestampIso: '2026-05-02T12:00:00.000Z',
      outputFolderPath: '/storage/emulated/0/Pictures/chatStamp/Chat', selectedSenders: [],
      counts: { totalSaved: 2, photos: 1, videos: 0, voice: 0, stickers: 0, documents: 1, failed: 0 },
      saveMethod: 'termux-parity', allFilesHadTimestampsFixed: false,
      savedFiles: [
        { ...common, filename: 'photo.jpg', scannedUri: 'content://media/external/images/media/11' },
        { ...common, filename: 'note.txt', outputPath: '/storage/emulated/0/Pictures/chatStamp/Chat/note.txt' }
      ]
    };
    expect(normalizeHistoryItem(item)).toMatchObject({
      outputDirectory: item.outputFolderPath,
      savedFiles: [
        { outcome: 'saved', insertedUri: item.savedFiles?.[0]?.scannedUri, destinationKind: 'media-store' },
        { outcome: 'saved', insertedUri: null, outputPath: item.savedFiles?.[1]?.outputPath, destinationKind: 'legacy-path' }
      ]
    });
  });
});
