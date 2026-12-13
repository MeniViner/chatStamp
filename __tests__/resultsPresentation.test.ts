import { verifiedMessageEvidence } from './fixtures/verifiedDate';
import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DoneScreen, ResultDetailsList, ResultRow } from '../src/screens/DoneScreen';
import { usePipelineStore } from '../src/store/pipelineStore';
import type { CompletionSummary, SaveFileResult } from '../src/types/media';

const state = vi.hoisted(() => ({ language: 'en', listeners: [] as (() => boolean)[], openGallery: vi.fn(), openFile: vi.fn(), openFolder: vi.fn(), discard: vi.fn() }));
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  type ListProps = { data: readonly SaveFileResult[]; initialNumToRender: number; ListHeaderComponent?: React.ReactNode;
    keyExtractor: (row: SaveFileResult, index: number) => string;
    renderItem: (value: { item: SaveFileResult; index: number }) => React.ReactNode };
  return { View: 'View', Pressable: 'Pressable', StatusBar: 'StatusBar', I18nManager: { isRTL: false }, StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
    BackHandler: { addEventListener: (_event: string, listener: () => boolean) => { state.listeners.push(listener); return { remove: () => { state.listeners.splice(state.listeners.indexOf(listener), 1); } }; } },
    // Windowing belongs to RN. This adapter executes the production renderItem
    // for the requested initial window, preserving the real memoized ResultRow.
    FlatList: (props: ListProps) => createElement('FlatList', props, props.ListHeaderComponent,
      ...props.data.slice(0, props.initialNumToRender).map((item, index) => createElement(React.Fragment, { key: props.keyExtractor(item, index) }, props.renderItem({ item, index })))),
  };
});
vi.mock('react-native-paper', () => ({ Chip: 'Chip', Text: 'Text', Snackbar: 'Snackbar' }));
vi.mock('../src/components/ConfirmDialog', () => ({ ConfirmDialog: 'ConfirmDialog' }));
vi.mock('../src/components/BottomSheet', () => ({ PremiumBottomSheet: 'PremiumBottomSheet' }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'Icon' }));
vi.mock('expo-image', () => ({ Image: 'Image' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('../src/native/mediaPreviews', () => ({ getThumbnail: vi.fn(), invalidateThumbnail: vi.fn() }));
// Real StatusBadge/InfoBanner/list rows keep status labels and action targets observable as rendered text and Pressables.
vi.mock('../src/components/AppUi', async (importOriginal) => ({ ...await importOriginal<typeof import('../src/components/AppUi')>(),
  PrimaryButton: 'PrimaryButton', SecondaryButton: 'SecondaryButton', MediaThumbnail: 'MediaThumbnail', ExpandableTechnicalDetails: 'ExpandableTechnicalDetails', FilePathText: 'FilePathText' }));
vi.mock('../src/screens/WizardScreen', async () => {
  const { createElement } = await import('react');
  return { FooterActions: 'FooterActions', WizardScreen: ({ footer, children, ...props }: { footer?: React.ReactNode; children?: React.ReactNode }) => createElement('WizardScreen', props, children, footer) };
});
vi.mock('../src/store/settingsStore', () => ({ useSettingsStore: (select: (value: unknown) => unknown) => select({ settings: { developerMode: false, customFolder: null } }) }));
vi.mock('../src/services/operationCoordinator', () => ({ discardImport: state.discard, startSaving: vi.fn() }));
vi.mock('../src/native/androidIntents', () => ({ openGalleryBestEffort: state.openGallery, openSavedFileBestEffort: state.openFile,
  openExportFolderBestEffort: ({ outputDirectory, outputFolderPath, folderTreeUri }: { outputDirectory?: string; outputFolderPath?: string; folderTreeUri?: string | null }) =>
    state.openFolder(outputDirectory ?? outputFolderPath, folderTreeUri ? { treeUri: folderTreeUri, persistedPermission: true } : null, outputDirectory ?? outputFolderPath),
  openFolderBestEffort: state.openFolder, shouldShowOpenGallery: (rows: SaveFileResult[]) => rows.some((row) => row.ok && row.mediaType === 'photo') }));
vi.mock('../src/native/outputFiles', () => ({ shareOutputFiles: vi.fn() }));
// Each color resolves to its role name so the banner tone stays observable.
vi.mock('../src/theme/useAppTheme', () => ({ useAppTheme: () => ({ colors: new Proxy<Record<string, string>>({}, { get: (_target, key) => `role:${String(key)}` }) }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values ? `${key}|${JSON.stringify(values)}` : key, i18n: { resolvedLanguage: state.language } }) }));

const host = (name: string) => name as React.ElementType;
const renderers: ReactTestRenderer[] = [];
const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = env.IS_REACT_ACT_ENVIRONMENT;
beforeAll(() => { env.IS_REACT_ACT_ENVIRONMENT = true; });
afterAll(() => { if (previous === undefined) delete env.IS_REACT_ACT_ENVIRONMENT; else env.IS_REACT_ACT_ENVIRONMENT = previous; });
beforeEach(() => { state.language = 'en'; state.listeners.length = 0; state.openGallery.mockReset().mockResolvedValue('opened'); state.openFile.mockReset().mockResolvedValue('opened'); state.openFolder.mockReset().mockResolvedValue('opened'); state.discard.mockReset().mockResolvedValue(undefined); usePipelineStore.getState().reset(); });
afterEach(async () => { await act(async () => renderers.splice(0).forEach((renderer) => renderer.unmount())); vi.restoreAllMocks(); });
const row = (id: string, patch: Partial<SaveFileResult> = {}): SaveFileResult => ({ filename: `${id}.jpg`, entryId: id, ok: true, outcome: 'saved', mediaType: 'photo', insertedUri: `content://media/external/images/${id}`,
  ...verifiedMessageEvidence(), dateCorrectionVerified: true, galleryMaySortByImportTime: false, ...patch });
const completion = (results: SaveFileResult[]): CompletionSummary => ({ saved: results.filter((value) => value.ok && value.outcome === 'saved').length, failed: results.filter((value) => value.outcome === 'failed').length,
  cancelled: results.filter((value) => value.outcome === 'cancelled').length, skipped: results.filter((value) => value.outcome === 'skipped').length,
  dateCorrected: results.filter((value) => value.ok && value.dateCorrectionVerified).length, dateCorrectionFailed: 0, mayShowImportTime: 0, cacheCleared: false, results, outputDirectory: '/Pictures/chatStamp/Synthetic' });
async function mount(element: React.ReactElement) { let renderer!: ReactTestRenderer; await act(async () => { renderer = TestRenderer.create(element); renderers.push(renderer); }); return renderer; }
const plain = (value: React.ReactNode): string => Array.isArray(value) ? value.map(plain).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const text = (renderer: ReactTestRenderer) => renderer.root.findAllByType(host('Text')).map((node) => plain(node.props.children)).join('\n');

describe('actual result row save/date facts', () => {
  it('keeps a JPEG result on the actual photo thumbnail/status path without old English video wording', async () => {
    const renderer = await mount(React.createElement(ResultRow, { result: row('IMG-synthetic') }));
    expect(renderer.root.findByType(host('MediaThumbnail')).props.mediaType).toBe('photo');
    expect(text(renderer)).toContain('IMG-synthetic.jpg');
    expect(text(renderer)).toContain('results.status.dateFixed');
    expect(text(renderer)).not.toMatch(/Video saved|וידאו נשמר/);
  });

  it.each([
    ['saved/date verified', {}, 'results.fileSaved', 'results.dateVerified'],
    ['saved/date unverified', { dateCorrectionVerified: false, dateVerification: 'unverified' }, 'results.fileSaved', 'results.dateNotVerified'],
    ['saved/date ambiguous', { dateAmbiguous: true }, 'results.fileSaved', 'results.dateNotVerified'],
    ['filename estimate despite native readback', { timestampSource: 'filename', dateCorrectionVerified: false }, 'results.fileSaved', 'results.dateNotVerified'],
    ['ZIP-entry estimate despite native readback', { timestampSource: 'zip-entry', dateCorrectionVerified: false }, 'results.fileSaved', 'results.dateNotVerified'],
    ['saved/date unavailable', { verificationReason: 'date-unavailable' }, 'results.fileSaved', 'results.dateNotVerified'],
    ['cancelled', { ok: false, outcome: 'cancelled', dateCorrectionVerified: false, dateVerification: 'unverified' }, 'results.fileCancelled', 'results.dateNotVerified'],
    ['failed', { ok: false, outcome: 'failed', dateCorrectionVerified: false, dateVerification: 'unverified' }, 'results.fileNotSaved', 'results.dateNotVerified'],
  ] as const)('%s remains separate facts', async (_name, patch, savedKey, dateKey) => {
    const renderer = await mount(React.createElement(ResultRow, { result: row('one', patch) }));
    expect(text(renderer)).toContain(savedKey); expect(text(renderer)).toContain(dateKey);
    if (dateKey === 'results.dateNotVerified') expect(text(renderer)).not.toContain('results.dateVerified');
    if ('dateAmbiguous' in patch || 'timestampSource' in patch) {
      expect(text(renderer)).toContain('results.status.approximateDate');
      expect(text(renderer)).not.toContain('results.status.dateFixed');
    }
  });

  it('renders the row in the app language and the recorded source time zone', async () => {
    state.language = 'he'; const value = row('one');
    const renderer = await mount(React.createElement(ResultRow, { result: value }));
    const sourceClock = new Intl.DateTimeFormat('he', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jerusalem' });
    expect(text(renderer)).toContain(sourceClock.format(new Date('2019-02-26T10:00:00Z')));
  });

  it('does not describe a skipped existing row as a newly saved file', async () => {
    const renderer = await mount(React.createElement(ResultRow, { result: row('existing', { outcome: 'skipped' }) }));
    expect(text(renderer)).toContain('results.status.alreadySaved');
    expect(text(renderer)).not.toContain('results.fileSaved');
  });

  it('uses a translated typed failure code and keeps raw native English out of the ordinary row', async () => {
    const failure = row('failure', { ok: false, outcome: 'failed', failureCode: 'NO_SPACE', failureReason: 'Native write failed at buffer 42', dateCorrectionVerified: false });
    const renderer = await mount(React.createElement(ResultRow, { result: failure }));
    expect(text(renderer)).toContain('error.codes.NO_SPACE');
    expect(text(renderer)).not.toContain('Native write failed at buffer 42');
    const developer = await mount(React.createElement(ResultRow, { result: failure, developerMode: true }));
    expect(text(developer)).toContain('Native write failed at buffer 42');
  });
});

describe('production Results details virtualization and Back', () => {
  it.each([500, 5_000])('hands %i rows to FlatList but mounts only its initial8 actual ResultRow bodies', async (count) => {
    const body = ResultRow as unknown as { type: (props: { result: SaveFileResult }) => React.ReactNode };
    const observed = vi.spyOn(body, 'type');
    const results = Array.from({ length: count }, (_, index) => row(String(index)));
    const renderer = await mount(React.createElement(ResultDetailsList, { results }));
    const list = renderer.root.findByType(host('FlatList'));
    expect(list.props).toMatchObject({ data: results, initialNumToRender: 8, maxToRenderPerBatch: 8, windowSize: 5 });
    expect(observed).toHaveBeenCalledTimes(8);
    expect(observed.mock.calls.map(([props]) => props.result.entryId)).toEqual(results.slice(0, 8).map((value) => value.entryId));
    expect(new Set(results.map((value, index) => list.props.keyExtractor(value, index))).size).toBe(count);
  });

  it('shows all files by default and clears the issue filter on Back', async () => {
    const results = [row('good'), row('dateIssue', { dateCorrectionVerified: false, dateVerification: 'unverified' }), row('failed', { ok: false, outcome: 'failed' }), row('cancelled', { ok: false, outcome: 'cancelled' })];
    usePipelineStore.getState().setCompletion(completion(results));
    const renderer = await mount(React.createElement(DoneScreen));
    const ids = () => renderer.root.findByType(host('FlatList')).props.data.map((value: SaveFileResult) => value.entryId);
    expect(ids()).toEqual(results.map((value) => value.entryId));
    const toggle = () => renderer.root.findAllByType(host('Pressable')).find((node) =>
      node.props.accessibilityLabel === 'results.showIssues' || node.props.accessibilityLabel === 'results.allFiles')!;
    expect(toggle().props.accessibilityLabel).toBe('results.showIssues');
    await act(async () => toggle().props.onPress());
    expect(ids()).toEqual(['dateIssue', 'failed', 'cancelled']);
    expect(toggle().props.accessibilityLabel).toBe('results.allFiles');
    expect(text(renderer)).toContain('results.issues');
    await act(async () => { expect([...state.listeners].reverse().some((listener) => listener())).toBe(true); });
    expect(ids()).toEqual(results.map((value) => value.entryId));
    expect(renderer.root.findByType(host('ConfirmDialog')).props.visible).toBe(false);
    await act(async () => { expect([...state.listeners].reverse().some((listener) => listener())).toBe(true); });
    expect(renderer.root.findByType(host('ConfirmDialog')).props.visible).toBe(true);
    await act(async () => renderer.root.findByType(host('ConfirmDialog')).props.onDismiss());
    expect(state.discard).not.toHaveBeenCalled(); expect(usePipelineStore.getState().completion?.results).toBe(results);
  });

  it('opens the parent for a grouped export and can also open its audio subfolder', async () => {
    const outputDirectory = 'primary/chatStamp/Synthetic';
    const folderTreeUri = 'content://com.android.externalstorage.documents/tree/primary%3AchatStamp';
    const results = [
      row('one', { exportDirectory: outputDirectory, outputDirectory: `${outputDirectory}/Photos`, groupedByFileType: true }),
      row('two', { mediaType: 'audio', exportDirectory: outputDirectory, outputDirectory: `${outputDirectory}/Audio`, groupedByFileType: true }),
    ];
    usePipelineStore.getState().setCompletion({ ...completion(results), outputDirectory, folderTreeUri, saveMethod: 'saf-custom-folder' });
    const renderer = await mount(React.createElement(DoneScreen));
    const target = { treeUri: folderTreeUri, persistedPermission: true };
    const primary = renderer.root.findByType(host('PrimaryButton'));
    await act(async () => primary.props.onPress());
    expect(state.openFolder).toHaveBeenCalledWith(outputDirectory, target, outputDirectory);
    const audio = renderer.root.findAllByType(host('Chip')).find((node) => node.props.children === 'Audio')!;
    expect(audio.props.icon).toBe('folder-music-outline');
    await act(async () => audio.props.onPress());
    expect(state.openFolder).toHaveBeenLastCalledWith(`${outputDirectory}/Audio`, target, `${outputDirectory}/Audio`);
    expect(renderer.root.findByType(host('FlatList')).props.data).toEqual(results);
  });

  it('shows the 4 saved and 20 cancelled summary and opens the export folder from the primary action', async () => {
    const results = [...Array.from({ length: 4 }, (_, index) => row(`saved-${index}`)), row('existing', { outcome: 'skipped' }),
      ...Array.from({ length: 20 }, (_, index) => row(`cancel-${index}`, { ok: false, outcome: 'cancelled', dateCorrectionVerified: false }))];
    const outputDirectory = '/storage/emulated/0/Download/chatStamp/Synthetic';
    usePipelineStore.getState().setCompletion({ ...completion(results), outputDirectory });
    const renderer = await mount(React.createElement(DoneScreen));
    expect(text(renderer)).toContain('"saved":4'); expect(text(renderer)).toContain('"cancelled":20');
    expect(text(renderer)).toContain('results.alreadySavedCount|{"count":1}');
    const primary = renderer.root.findByType(host('PrimaryButton'));
    expect(renderer.root.findAllByType(host('FilePathText')).map((node) => node.props.value)).toContain('Download/chatStamp/Synthetic');
    expect(primary.props.children).toBe('results.openFolder');
    await act(async () => primary.props.onPress());
    expect(state.openFolder).toHaveBeenCalledExactlyOnceWith(outputDirectory, null, outputDirectory);
    expect(state.openGallery).not.toHaveBeenCalled();
    expect(state.openFile).not.toHaveBeenCalled();
  });
});

describe('Done summary banner reports success only without failures, cancellations or date issues', () => {
  const bannerIcon = (renderer: ReactTestRenderer) => renderer.root.findAllByType(host('Icon'))
    .find((node) => node.props.name === 'check-circle-outline' || node.props.name === 'alert-circle-outline')!;
  async function banner(results: SaveFileResult[]) {
    usePipelineStore.getState().setCompletion(completion(results));
    const renderer = await mount(React.createElement(DoneScreen));
    const icon = bannerIcon(renderer);
    expect(icon).toBeDefined();
    return { name: icon.props.name as string, color: icon.props.color as string };
  }

  it('shows the success check when every file saved with a verified date', async () => {
    expect(await banner([row('a'), row('b')])).toEqual({ name: 'check-circle-outline', color: 'role:onPrimaryContainer' });
  });

  it.each([
    ['an unverified date', { dateCorrectionVerified: false, dateVerification: 'unverified' }],
    ['a Gallery that may sort by import time', { galleryMaySortByImportTime: true }],
  ] as const)('shows the neutral alert when a saved file has %s', async (_label, patch) => {
    const result = await banner([row('a'), row('b', patch)]);
    expect(result).toEqual({ name: 'alert-circle-outline', color: 'role:onSurfaceVariant' });
  });

  it.each([
    ['failed', { ok: false, outcome: 'failed', dateCorrectionVerified: false }],
    ['cancelled', { ok: false, outcome: 'cancelled', dateCorrectionVerified: false }],
  ] as const)('shows the neutral alert when a file %s', async (_label, patch) => {
    expect(await banner([row('a'), row('b', patch)])).toEqual({ name: 'alert-circle-outline', color: 'role:onSurfaceVariant' });
  });
});

describe('per-file date evidence', () => {
  it('shows the transcript entry, original clock, source precision and the independently read fields', async () => {
    const date = '2025-01-15T10:00:00.000Z';
    const savedTime = Date.parse(date) + 3000;
    const result = row('proof', { whatsAppDateIso: date, sourceDateIso: date, sourceDateKind: 'chat', timestampSource: 'chat',
      messageIndex: 2, sourceClockText: '15/01/2025 12:00', senderName: 'Noa', sourceTranscriptPath: 'chat.txt',
      datePrecision: 'minute', timeZone: 'Asia/Jerusalem', timeZoneAssumed: false, targetTimestampMillis: savedTime,
      mediaStoreDateTaken: savedTime, embeddedTimestampMillis: savedTime, observedModifiedMillis: null });
    const renderer = await mount(React.createElement(ResultRow, { result }));
    const visible = text(renderer);
    for (const entry of ['chat.txt', '15/01/2025 12:00', 'Noa', 'evidence.entry|{"number":3}', 'evidence.units.minute',
      'evidence.confirmedZone', 'evidence.ordering', '2025-01-15T10:00:03.000Z', 'evidence.modified|{"date":"evidence.unavailable"}']) {
      expect(visible).toContain(entry);
    }
  });

  it('reports a filename-only item in the default file list even with successful index and metadata readback', async () => {
    usePipelineStore.setState({ completion: completion([row('fallback', { timestampSource: 'filename', sourceDateKind: 'filename',
      datePrecision: 'day', dateCorrectionVerified: false })]) });
    const renderer = await mount(React.createElement(DoneScreen));
    expect(text(renderer)).toContain('results.allFiles');
    expect(text(renderer)).toContain('fallback.jpg');
    expect(text(renderer)).toContain('results.dateNotVerified');
  });
});
