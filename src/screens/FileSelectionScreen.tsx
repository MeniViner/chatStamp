import React from 'react';
import { BackHandler, FlatList, Keyboard, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Button, Chip, IconButton, Searchbar, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { usePipelineStore } from '../store/pipelineStore';
import { useAppTheme } from '../theme/useAppTheme';
import { getMediaDateIso, getMediaSaveTime, getMediaSender, isApproximateDate, UNKNOWN_SENDER, CHAT_TRANSCRIPT_SENDER } from '../lib/mediaMetadata';
import { formatSourceDate } from '../lib/dateEvidence';
import { addDaysToDayKey, dayKeyAt, formatDayKey, isValidDayKey, todayDayKey } from '../lib/dateKeys';
import { lastExportDayFromHistory, selectionFilterFor, withAppliedSelectionFilter } from '../lib/fileSelectionFilter';
import { logger } from '../lib/logger';
import { DEFAULT_OUTPUT_ROOT, displayOutputChatName, exportChatFolderName, exportFolderKind, localizedOutputFolderLabels, outputChatName } from '../lib/outputOrganization';
import { isSaveableMediaType } from '../lib/mediaUi';
import { isContactFile } from '../lib/mediaClassifier';
import { selectionState, selectionTotals, selectedIdsInOrder, setIdsSelected } from '../store/fileSelectionState';
import { MediaSelectionList, SelectionFooter, type MediaCellItem } from '../components/MediaSelectionList';
import { MediaViewer, useSharedMediaAudio, useViewerVideoController } from '../components/MediaViewer';
import { useMediaThumbnails } from '../components/useMediaThumbnails';
import { PremiumBottomSheet } from '../components/BottomSheet';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { authorizeExportDestination, captureSaveIntent, discardImport, startSaving } from '../services/operationCoordinator';
import { PrimaryButton } from '../components/AppUi';
import { ExportLayoutSheet } from '../components/ExportLayoutSheet';
import { useSettingsStore } from '../store/settingsStore';
import { useHistoryStore } from '../store/historyStore';
import type { ExportLayout } from '../types/media';
import { WizardScreen } from './WizardScreen';

type Tab = 'all' | 'photos' | 'videos' | 'voice' | 'documents' | 'contacts';
const tabs: readonly Tab[] = ['all', 'photos', 'videos', 'voice', 'documents', 'contacts'];
const inTab = (item: MediaCellItem, tab: Tab) => tab === 'all' || (tab === 'photos' ? ['photo', 'gif', 'sticker'].includes(item.mediaType)
  : tab === 'videos' ? item.mediaType === 'video' : tab === 'voice' ? ['audio', 'voice'].includes(item.mediaType)
  : tab === 'contacts' ? isContactFile(item.filename)
  : item.mediaType === 'document' && !isContactFile(item.filename));

export function FileSelectionScreen() {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme(), dimensions = useWindowDimensions();
  const mediaFiles = usePipelineStore((state) => state.mediaFiles), selectedIds = usePipelineStore((state) => state.selectedFileIds);
  const active = usePipelineStore((state) => state.stage === 'selectFiles');
  const openOverlay = usePipelineStore((state) => state.openOverlayStage);
  const settings = useSettingsStore((state) => state.settings);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const historyItems = useHistoryStore((state) => state.items);
  const zipName = usePipelineStore((state) => state.zipName), importSummary = usePipelineStore((state) => state.importSummary);
  const toggle = usePipelineStore((state) => state.toggleFile), setSelection = usePipelineStore((state) => state.setSelectedFiles);
  const conversation = usePipelineStore((state) => state.conversation);
  const [showAll, setShowAll] = React.useState(false);
  const savedIds = React.useMemo(() => new Set(conversation?.previouslySavedIds), [conversation]);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const chatName = outputChatName(zipName);
  const filterKey = conversation?.conversationId ?? chatName;
  const rememberedFilter = selectionFilterFor(settings.selectionFilters, filterKey);
  const lastExportDay = rememberedFilter?.lastExportDay ?? lastExportDayFromHistory(historyItems, chatName, timeZone);
  const initialFrom = rememberedFilter?.from ?? lastExportDay ?? '';
  const [query, setQuery] = React.useState(''), [tab, setTab] = React.useState<Tab>('all');
  const [search, setSearch] = React.useState(false), [filters, setFilters] = React.useState(false), [discard, setDiscard] = React.useState(false);
  const [summaryOpen, setSummaryOpen] = React.useState(false);
  const [layoutOpen, setLayoutOpen] = React.useState(false);
  const [layout, setLayout] = React.useState<ExportLayout>();
  const [folderFailed, setFolderFailed] = React.useState(false);
  const configuredLayout = settings.outputOrganization.mode;
  const alternateLayout = configuredLayout === 'all-in-one' ? undefined : configuredLayout;
  const needsFolder = settings.saveDestinationMode === 'custom-folder' && !settings.customFolder;
  const [senders, setSenders] = React.useState<ReadonlySet<string> | null>(null);
  const [range, setRange] = React.useState(() => ({ from: initialFrom, to: '' }));
  const [draftRange, setDraftRange] = React.useState(range);
  const [newest, setNewest] = React.useState(rememberedFilter?.newest ?? true);
  const [currentId, setCurrentId] = React.useState<string | null>(null), [listWidth, setListWidth] = React.useState(dimensions.width - 48);
  const saveReserved = React.useRef(false);
  const saveGeneration = React.useRef(0), alive = React.useRef(true);
  const [startingSave, setStartingSave] = React.useState(false);
  const cancelPendingSave = React.useCallback(() => { saveGeneration.current++; saveReserved.current = false; setStartingSave(false); }, []);
  const dismissLayout = React.useCallback(() => { cancelPendingSave(); setLayoutOpen(false); }, [cancelPendingSave]);
  React.useEffect(() => {
    const generation = saveGeneration;
    alive.current = true;
    return () => { alive.current = false; generation.current++; };
  }, []);
  const video = useViewerVideoController(), audio = useSharedMediaAudio();
  const language = i18n.resolvedLanguage ?? 'en';
  const today = todayDayKey(new Date(), timeZone);
  const sevenDaysAgo = today ? addDaysToDayKey(today, -6) : null;
  const thirtyDaysAgo = today ? addDaysToDayKey(today, -29) : null;
  const allItems = React.useMemo<readonly MediaCellItem[]>(() => mediaFiles.filter((file) => isSaveableMediaType(file.mediaType)).map((file) => {
    const rawSender = getMediaSender(file), millis = getMediaSaveTime(file), date = getMediaDateIso(file);
    return { id: file.id, filename: file.filename, uri: file.uri, mediaType: file.mediaType, sourceKind: file.sourceKind, sizeBytes: file.sizeBytes, dateMillis: millis,
      sender: rawSender === UNKNOWN_SENDER ? t('fileSelection.unknownSender') : rawSender === CHAT_TRANSCRIPT_SENDER ? t('picker.transcript') : rawSender,
      dateLabel: date && Number.isFinite(Date.parse(date)) ? formatSourceDate(date, file.datePrecision, language, file.timeZone ?? timeZone) : t('picker.date.missing'),
      dateBadge: millis === undefined ? 'missing' : isApproximateDate(file) ? 'approximate' : 'known', dayKey: dayKeyAt(millis, file.timeZone ?? timeZone) };
  }), [mediaFiles, language, t, timeZone]);
  const senderOptions = React.useMemo(() => [...new Set(allItems.map((item) => item.sender))], [allItems]);
  const validDate = (value: string) => value === '' || isValidDayKey(value);
  const datesValid = validDate(draftRange.from) && validDate(draftRange.to)
    && (!draftRange.from || !draftRange.to || draftRange.from <= draftRange.to);
  const { from, to } = filters && datesValid ? draftRange : range;
  const isQuickRange = (day: string | null | undefined) => Boolean(day) && draftRange.to === '' && draftRange.from === day;
  const activeDateLabel = range.from && range.to
    ? t('picker.activeRange', { from: formatDayKey(range.from, language), to: formatDayKey(range.to, language) })
    : range.from ? t('picker.activeFrom', { date: formatDayKey(range.from, language) })
    : range.to ? t('picker.activeTo', { date: formatDayKey(range.to, language) }) : '';
  function openFilters() {
    setDraftRange(range);
    setFilters(true);
  }
  function persistFilter(nextFrom: string, nextNewest: boolean) {
    if (!updateSettings) return;
    const next = withAppliedSelectionFilter(settings.selectionFilters ?? {}, filterKey, nextFrom, nextNewest, new Date().toISOString());
    void Promise.resolve(updateSettings({ selectionFilters: next }))
      .catch((error: unknown) => logger.warn('selectionFilterSaveFailed', error));
  }
  function applyFilters() {
    if (!datesValid) return;
    setRange(draftRange);
    persistFilter(draftRange.from, newest);
    setFilters(false);
  }
  function clearDates() {
    setRange({ from: '', to: '' });
    setDraftRange({ from: '', to: '' });
    persistFilter('', newest);
  }
  function resetFilters() {
    setSenders(null); setDraftRange({ from: '', to: '' }); setRange({ from: '', to: '' });
    setNewest(true); setQuery(''); setTab('all');
    persistFilter('', true);
  }
  const baseItems = React.useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return allItems.filter((item) => (showAll || !savedIds.has(item.id)) && (!senders || senders.has(item.sender))
      && (!normalized || `${item.filename} ${item.sender}`.toLocaleLowerCase().includes(normalized))
      && (!from || (item.dayKey !== null && item.dayKey >= from))
      && (!to || (item.dayKey !== null && item.dayKey <= to)))
      .sort((a, b) => {
        const aTranscript = a.sourceKind === 'chat-transcript', bTranscript = b.sourceKind === 'chat-transcript';
        if (aTranscript !== bTranscript) return aTranscript ? -1 : 1;
        if (a.dateMillis === undefined) return b.dateMillis === undefined ? 0 : 1;
        if (b.dateMillis === undefined) return -1;
        return (newest ? -1 : 1) * (a.dateMillis - b.dateMillis);
      });
  }, [allItems, from, newest, query, savedIds, senders, showAll, to]);
  const visibleItems = React.useMemo(() => baseItems.filter((item) => inTab(item, tab)), [baseItems, tab]);
  const visibleIds = React.useMemo(() => visibleItems.map((item) => item.id), [visibleItems]);
  const { thumbnails, onViewableIds, onThumbnailError } = useMediaThumbnails(visibleItems);
  const totals = selectionTotals(visibleItems, selectedIds), allState = selectionState(selectedIds, visibleIds);
  const current = React.useRef({ visibleItems, audio, selectedIds, visibleIds }); current.current = { visibleItems, audio, selectedIds, visibleIds };
  const pageGeneration = React.useRef(0);
  const page = React.useCallback((id: string) => {
    const p = current.current, item = p.visibleItems.find((entry) => entry.id === id); if (!item) return;
    const request = ++pageGeneration.current;
    p.audio.stop(); video.request(null); setCurrentId(id);
    if (item.mediaType === 'video') void p.audio.release().then(() => {
      if (request === pageGeneration.current) video.request({ fileId: item.id, uri: item.uri });
    }, () => { if (request === pageGeneration.current) video.failClosed(); });
  }, [video]);
  const dismissViewer = React.useCallback(() => { pageGeneration.current++; current.current.audio.stop(); video.request(null); setCurrentId(null); }, [video]);
  React.useEffect(() => {
    if (!active) { dismissLayout(); dismissViewer(); void current.current.audio.release().catch(() => undefined); }
  }, [active, dismissLayout, dismissViewer]);
  const playAudio = React.useCallback((id: string) => {
    const p = current.current, item = p.visibleItems.find((entry) => entry.id === id); if (item) { video.request(null); p.audio.play(item); }
  }, [video]);
  const toggleAll = React.useCallback(() => {
    const p = current.current; setSelection(setIdsSelected(p.selectedIds, p.visibleIds, selectionState(p.selectedIds, p.visibleIds) !== 'all'));
  }, [setSelection]);
  function showExportLayout() {
    if (totals.selected === 0 || saveReserved.current) return;
    Keyboard.dismiss();
    setLayout(alternateLayout ? undefined : 'all-in-one');
    setFolderFailed(false);
    setLayoutOpen(true);
  }
  const save = React.useCallback(() => {
    if (saveReserved.current) return;
    const p = current.current;
    const ids = [...selectedIdsInOrder(p.visibleIds, p.selectedIds)];
    const intent = captureSaveIntent(layout);
    if (!ids.length || !intent) return;
    const request = ++saveGeneration.current;
    saveReserved.current = true; setStartingSave(true);
    setFolderFailed(false);
    void (async () => {
      let authorized;
      try {
        authorized = await authorizeExportDestination(intent, () => alive.current && request === saveGeneration.current);
      } catch {
        if (alive.current && request === saveGeneration.current) setFolderFailed(true);
        return;
      }
      if (!authorized || !alive.current || request !== saveGeneration.current) return;
      usePipelineStore.getState().prepareSave(ids);
      setLayoutOpen(false);
      p.audio.stop();
      video.request(null);
      await p.audio.release();
      if (alive.current && request === saveGeneration.current) await startSaving(authorized);
    })().catch((error: unknown) => {
      if (alive.current && request === saveGeneration.current) usePipelineStore.getState().setError(error);
    }).finally(() => { if (alive.current && request === saveGeneration.current) cancelPendingSave(); });
  }, [cancelPendingSave, layout, video]);
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (currentId) dismissViewer(); else if (layoutOpen) dismissLayout(); else if (filters) setFilters(false); else if (search) setSearch(false); else { cancelPendingSave(); setDiscard(true); }
      return true;
    }); return () => sub.remove();
  }, [cancelPendingSave, currentId, dismissLayout, dismissViewer, filters, layoutOpen, search]);
  React.useEffect(() => { if (currentId && !visibleIds.includes(currentId)) dismissViewer(); }, [currentId, dismissViewer, visibleIds]);
  return <WizardScreen stage="selectFiles" titleMode="compact" title={displayOutputChatName(zipName, t('outputFolders.importedChat'))} onBack={() => { cancelPendingSave(); setDiscard(true); }}
    actions={<><IconButton icon="magnify" accessibilityLabel={t('picker.search')} onPress={() => setSearch((value) => !value)} /><IconButton icon="filter-variant" accessibilityLabel={t('picker.filters')} onPress={openFilters} /><IconButton icon="cog-outline" accessibilityLabel={t('settings.title')} onPress={() => { cancelPendingSave(); Keyboard.dismiss(); openOverlay('settings'); }} /></>}
    footer={<SelectionFooter {...totals} saving={startingSave} state={allState} onToggleAll={toggleAll} onSave={showExportLayout} />}>
    {savedIds.size ? <View style={styles.activeFilter}>
      <Text variant="bodySmall" style={styles.activeFilterText}>{t(showAll ? 'library.showingAll' : 'library.showingNew')}</Text>
      <Button compact onPress={() => setShowAll((value) => !value)}>{t(showAll ? 'library.newOnly' : 'library.showAll')}</Button>
    </View> : null}
    {search ? <Searchbar value={query} onChangeText={setQuery} placeholder={t('picker.search')} accessibilityLabel={t('picker.search')} autoFocus
      style={[styles.search, { backgroundColor: theme.colors.surfaceContainerHigh ?? theme.colors.surfaceVariant }]} /> : null}
    <ScrollView horizontal style={styles.tabs} contentContainerStyle={styles.tabContent} showsHorizontalScrollIndicator={false}>
      {tabs.map((kind) => { const count = baseItems.filter((item) => inTab(item, kind)).length;
        const selected = tab === kind;
        return count || kind === 'all' ? <Chip key={kind} selected={selected} mode="flat" accessibilityRole="tab"
          accessibilityState={{ selected }} accessibilityLabel={t('picker.tabCount', { tab: t(`picker.tabs.${kind}`), count })}
          showSelectedCheck={false} style={[styles.tab, { backgroundColor: selected ? theme.colors.secondaryContainer : theme.colors.surfaceContainer ?? theme.colors.surfaceVariant }]}
          selectedColor={selected ? theme.colors.onSecondaryContainer : theme.colors.onSurfaceVariant}
          textStyle={{ color: selected ? theme.colors.onSecondaryContainer : theme.colors.onSurfaceVariant, fontWeight: selected ? '700' : '500' }}
          onPress={() => setTab(kind)}>{t(`picker.tabs.${kind}`)} {count}</Chip> : null;
      })}
    </ScrollView>
    {range.from || range.to ? <View style={styles.activeFilter}>
      <Text variant="bodySmall" style={[styles.activeFilterText, { color: theme.colors.onSurfaceVariant }]}>{activeDateLabel}</Text>
      <Button compact onPress={clearDates} accessibilityLabel={t('picker.clearDates')}>{t('picker.clearDates')}</Button>
    </View> : null}
    {importSummary ? <Button compact onPress={() => setSummaryOpen(true)} accessibilityHint={t('picker.importSummary')}>
      {t('picker.matchCoverage', { matched: importSummary.matchedMedia, total: importSummary.matchedMedia + importSummary.unmatchedMedia })}
    </Button> : null}
    <View style={styles.list} onLayout={({ nativeEvent }) => setListWidth(nativeEvent.layout.width)}>
      <MediaSelectionList items={visibleItems} selectedIds={selectedIds} thumbnails={thumbnails} columns={dimensions.width >= 600 ? 5 : 3} width={listWidth}
        onOpen={page} onToggle={toggle} onSetSelection={setSelection} onViewableIds={onViewableIds} onThumbnailError={onThumbnailError}
        playingAudioId={audio.status.playing ? audio.activeId : undefined} onPlayAudio={playAudio} />
    </View>
    {audio.activeId && !currentId ? <View style={styles.inlineAudio}><Text>{t(audio.error ? 'viewer.audioError' : !audio.status.isLoaded ? 'viewer.loading' : 'viewer.audioProgress', { current: Math.floor(audio.status.currentTime), total: Math.floor(audio.status.duration) })}</Text><Button onPress={audio.stop}>{t('viewer.pause')}</Button></View> : null}
    <PremiumBottomSheet visible={filters} title={t('picker.filters')} onDismiss={() => setFilters(false)} footer={<PrimaryButton onPress={applyFilters} disabled={!datesValid}>{t('picker.apply')}</PrimaryButton>}>
      <Text variant="titleMedium">{t('picker.senders')}</Text>
      <View style={styles.senderChips}>{senderOptions.map((sender) => <Chip key={sender} selected={!senders || senders.has(sender)} onPress={() => setSenders((old) => {
        const next = new Set(old ?? senderOptions); if (next.has(sender)) next.delete(sender); else next.add(sender); return next;
      })}>{sender}</Chip>)}</View>
      <Text variant="titleMedium">{t('picker.dateRange')}</Text>
      <View style={styles.senderChips}>
        <Chip selected={!draftRange.from && !draftRange.to} onPress={() => setDraftRange({ from: '', to: '' })}>{t('picker.rangeAll')}</Chip>
        {lastExportDay ? <Chip selected={isQuickRange(lastExportDay)}
          onPress={() => setDraftRange({ from: lastExportDay, to: '' })}>{t('picker.sinceLastExport', { date: formatDayKey(lastExportDay, language) })}</Chip> : null}
        {today ? <Chip selected={isQuickRange(today)} onPress={() => setDraftRange({ from: today, to: '' })}>{t('picker.rangeToday')}</Chip> : null}
        {sevenDaysAgo ? <Chip selected={isQuickRange(sevenDaysAgo)} onPress={() => setDraftRange({ from: sevenDaysAgo, to: '' })}>{t('picker.last7Days')}</Chip> : null}
        {thirtyDaysAgo ? <Chip selected={isQuickRange(thirtyDaysAgo)} onPress={() => setDraftRange({ from: thirtyDaysAgo, to: '' })}>{t('picker.last30Days')}</Chip> : null}
      </View>
      <TextInput label={t('picker.from')} value={draftRange.from} onChangeText={(value) => setDraftRange(previous => ({ ...previous, from: value }))} placeholder="YYYY-MM-DD" accessibilityLabel={t('picker.from')} error={!datesValid} />
      <TextInput label={t('picker.to')} value={draftRange.to} onChangeText={(value) => setDraftRange(previous => ({ ...previous, to: value }))} placeholder="YYYY-MM-DD" accessibilityLabel={t('picker.to')} error={!datesValid} />
      {!datesValid ? <Text accessibilityRole="alert">{t('picker.invalidDate')}</Text> : null}
      <Text variant="titleMedium">{t('picker.sort')}</Text>
      <View style={styles.senderChips}><Chip selected={newest} onPress={() => setNewest(true)}>{t('picker.newest')}</Chip><Chip selected={!newest} onPress={() => setNewest(false)}>{t('picker.oldest')}</Chip></View>
      <Button onPress={resetFilters}>{t('picker.reset')}</Button>
    </PremiumBottomSheet>
    {layoutOpen ? <ExportLayoutSheet visible path={`${settings.saveDestinationMode === 'custom-folder' ?
      settings.customFolder?.readablePathLabel ?? settings.customFolder?.displayName ?? t('settings.customFolder') : DEFAULT_OUTPUT_ROOT}/${
      exportChatFolderName(zipName, localizedOutputFolderLabels((key) => t(key)))}`}
      timestamped={settings.outputOrganization.createExportTimestampFolder} count={totals.selected} layout={layout} alternateLayout={alternateLayout}
      categories={new Set(visibleItems.filter((item) => selectedIds.has(item.id)).map((item) => exportFolderKind(item.mediaType)))}
      needsFolder={needsFolder} busy={startingSave} failed={folderFailed}
      onSelect={setLayout} onDismiss={dismissLayout} onSave={save} /> : null}
    <PremiumBottomSheet visible={summaryOpen} title={t('picker.importSummary')} onDismiss={() => setSummaryOpen(false)} scrollable={false}>
      <FlatList data={importSummary?.skippedEntries ?? []} keyExtractor={(entry, index) => `${index}:${entry.sourcePath}`}
        ListHeaderComponent={importSummary ? <View style={styles.summary}>
          <Text>{t('picker.messageCounts', { messages: importSummary.parsedMessages ?? 0, senders: importSummary.senders,
            unparsed: importSummary.skippedChatLines })}</Text>
          <Text>{t('picker.matchCoverage', { matched: importSummary.matchedMedia, total: importSummary.matchedMedia + importSummary.unmatchedMedia })}</Text>
          <Text>{t('picker.referenceCounts', { references: importSummary.attachmentReferences ?? 0, missing: importSummary.missingAttachmentReferences ?? 0,
            undatable: importSummary.undatableAttachmentReferences ?? 0, excluded: importSummary.excludedAttachmentReferences ?? 0, ambiguous: importSummary.ambiguousAttachmentReferences ?? 0, omitted: importSummary.omittedMediaMessages ?? 0 })}</Text>
          <Text>{t('picker.unmatchedSources', { unmatched: importSummary.unmatchedMedia, filename: importSummary.filenameDates ?? 0,
            archive: importSummary.archiveDates ?? 0, undated: importSummary.undatedFiles ?? 0 })}</Text>
          {mediaFiles[0]?.timeZone ? <Text>{t(mediaFiles[0].timeZoneAssumed ? 'evidence.assumedZone' : 'evidence.confirmedZone', { zone: mediaFiles[0].timeZone })}</Text> : null}
          {importSummary.skippedZipEntries ? <>
            <Text>{t('picker.skippedEntries', { count: importSummary.skippedZipEntries })}</Text>
            <Text>{t('picker.skippedSample', { shown: importSummary.skippedEntries?.length ?? 0, total: importSummary.skippedZipEntries })}</Text>
          </> : null}
        </View> : null}
        renderItem={({ item }) => <View style={styles.skipped}><Text>{item.sourcePath}</Text><Text>{t(`picker.skippedReasons.${item.reason}`)}</Text></View>} />
    </PremiumBottomSheet>
    <MediaViewer items={visibleItems} currentId={active ? currentId : null} selectedIds={selectedIds} onPage={page} onDismiss={dismissViewer} onToggle={toggle} video={video} audio={audio} />
    <ConfirmDialog visible={discard} title={t('session.discardTitle')} body={t('session.discardBody')} confirmLabel={t('session.discard')} cancelLabel={t('common.cancel')}
      onDismiss={() => setDiscard(false)} onConfirm={() => { audio.stop(); video.request(null); void discardImport(); }} />
  </WizardScreen>;
}
const styles = StyleSheet.create({
  tabs: { flexGrow: 0, marginVertical: 8 }, tabContent: { gap: 8 }, tab: { borderRadius: 999 }, search: { borderRadius: 999, marginBottom: 4 }, list: { flex: 1 }, senderChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  activeFilter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  activeFilterText: { flexShrink: 1 },
  inlineAudio: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  summary: { gap: 10, paddingBottom: 12 },
  skipped: { minHeight: 64, paddingVertical: 8 },
});
