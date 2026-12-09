import React from 'react';
import { BackHandler, FlatList, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Snackbar, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FolderFallbackSheet } from '../components/FolderFallbackSheet';
import { ShareOutputSheet } from '../components/ShareOutputSheet';
import { ExpandableTechnicalDetails, FilePathText, InfoBanner, ListGroup, ListItem, MediaThumbnail, NavigationItem, PrimaryButton, SectionHeader, StatusBadge, surfaceRoles, textStyles } from '../components/AppUi';
import { usePipelineStore } from '../store/pipelineStore';
import { useSettingsStore } from '../store/settingsStore';
import { chooseZip, discardImport, retryCompletedCleanup, startSaving } from '../services/operationCoordinator';
import { openFolderBestEffort, openGalleryBestEffort, openSavedFileBestEffort, shouldShowOpenGallery } from '../native/androidIntents';
import { useAppTheme } from '../theme/useAppTheme';
import { FooterActions, WizardScreen } from './WizardScreen';
import type { SaveFileResult } from '../types/media';
import { completionPresentation, getResultRowKey, getResultStatusKey, isMessageDateVerified } from './resultsLogic';
import { errorMessageKey, pipelineErrorCode } from '../lib/pipelineErrors';
import { formatSourceDate } from '../lib/dateEvidence';
import { DateEvidence } from '../components/DateEvidence';
import { radius, spacing } from '../theme/designTokens';
import { getSelectedSaveCandidates } from '../store/selectionLogic';

export function DoneScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const completion = usePipelineStore((state) => state.completion);
  const developerMode = useSettingsStore((state) => state.settings.developerMode);
  const customFolder = useSettingsStore((state) => state.settings.customFolder);
  const mediaFiles = usePipelineStore((state) => state.mediaFiles);
  const selectedSenders = usePipelineStore((state) => state.selectedSenders);
  const selectedMediaTypes = usePipelineStore((state) => state.selectedMediaTypes);
  const selectedFileIds = usePipelineStore((state) => state.selectedFileIds);
  const [details, setDetails] = React.useState(false), [restartOpen, setRestartOpen] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false), [folderOpen, setFolderOpen] = React.useState(false);
  const [message, setMessage] = React.useState<string>();
  const results = React.useMemo(() => completion?.results ?? [], [completion?.results]);
  const facts = React.useMemo(() => completionPresentation(completion), [completion]);
  const alreadySaved = React.useMemo(() => results.filter((row) => row.outcome === 'skipped').length, [results]);
  const issues = React.useMemo(() => results.filter((row) => !row.ok || row.galleryMaySortByImportTime || (row.outcome !== 'skipped' && !isMessageDateVerified(row))), [results]);
  const firstSaved = results.find((row) => row.ok);
  const gallery = shouldShowOpenGallery(results);
  const remainingIds = React.useMemo(() => [...new Set(results.filter((row) => !row.ok && row.entryId).map((row) => row.entryId!))], [results]);
  const canRetry = remainingIds.length > 0 && getSelectedSaveCandidates(mediaFiles, selectedSenders, selectedMediaTypes,
    remainingIds.filter((id) => selectedFileIds.has(id))).length === remainingIds.length;
  const hasRemaining = Boolean((facts.cancelledCount || facts.failedCount) && completion && !completion.cacheCleared);
  const folder = completion?.outputDirectory ?? firstSaved?.outputPath?.replace(/[\\/][^\\/]+$/, '') ?? '';
  const back = React.useCallback(() => {
    if (details) setDetails(false); else setRestartOpen(true);
    return true;
  }, [details]);
  React.useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => listener.remove();
  }, [back]);
  async function openGallery() {
    if (await openGalleryBestEffort(folder, results) === 'manual-fallback') setMessage(t('results.openGalleryFallback'));
  }
  async function openFirstSaved() {
    if (await openSavedFileBestEffort(firstSaved) === 'manual-fallback') setMessage(t('results.openSavedFileFallback'));
  }
  async function openFolder() {
    if (await openFolderBestEffort(folder, completion?.saveMethod === 'saf-custom-folder' ? customFolder : null, completion?.outputDirectory) === 'manual-fallback') setFolderOpen(true);
  }
  async function retry() {
    usePipelineStore.getState().prepareSave(remainingIds);
    await startSaving();
  }
  // The check mark means every file saved with a verified date; any date issue keeps the neutral style.
  const success = facts.failedCount === 0 && facts.cancelledCount === 0 && Boolean(firstSaved) && issues.length === 0;
  const header = <View style={styles.header}>
    <InfoBanner icon={success ? 'check-circle-outline' : 'alert-circle-outline'} tone={success ? 'primary' : 'neutral'}
      body={t(facts.summaryKey, facts.summaryValues)}>
      {alreadySaved > 0 ? <Text variant="bodySmall" style={[textStyles.start, { color: success ? theme.colors.onPrimaryContainer : theme.colors.onSurfaceVariant }]}>
        {t('results.alreadySavedCount', { count: alreadySaved })}</Text> : null}
      {folder ? <FilePathText value={folder.replace(/^\/storage\/emulated\/\d+\//, '')} maxLines={3}
        style={success ? { color: theme.colors.onPrimaryContainer } : undefined} /> : null}
    </InfoBanner>
    {completion && !completion.cacheCleared && !facts.failedCount && !facts.cancelledCount ? <NavigationItem
      icon="broom" title={t('results.retryCleanup')} description={t('results.cleanupIncomplete')}
      onPress={() => { void retryCompletedCleanup().catch(() => setMessage(t('results.cleanupFailed'))); }} /> : null}
    <ListGroup>
      {firstSaved ? <NavigationItem icon="share-variant-outline" title={t('results.shareOutputFiles')} onPress={() => setShareOpen(true)} /> : null}
      {gallery ? <NavigationItem icon="image-multiple-outline" title={t('results.openGallery')} onPress={() => { void openGallery(); }} /> : null}
      {hasRemaining ? <NavigationItem icon="refresh" onPress={() => { if (canRetry) void retry(); else void chooseZip(); }}
        title={t(canRetry ? facts.cancelledCount > 0 ? 'results.retryRemainingFiles' : 'results.retryFailedFiles' : 'results.reimportRemainingFiles')}
        description={!canRetry ? t('results.reimportRequired') : undefined} /> : null}
      <ListItem icon="format-list-bulleted" title={t(details ? 'results.hideDetails' : 'results.details')} onPress={() => setDetails((value) => !value)}
        trailing={<MaterialCommunityIcons name={details ? 'chevron-up' : 'chevron-down'} size={24} color={theme.colors.onSurfaceVariant} />} />
    </ListGroup>
    {!details && issues.length ? <SectionHeader icon="alert-outline" label={t('results.issues')} /> : null}
  </View>;
  return <WizardScreen stage="results" title={t(facts.titleKey)} onBack={back}
    footer={<FooterActions>{firstSaved ? <PrimaryButton icon={folder ? 'folder-open-outline' : 'file-outline'} onPress={() => { void (folder ? openFolder() : openFirstSaved()); }}>
      {t(folder ? 'results.openFolder' : 'results.openFirstSavedItem')}
    </PrimaryButton> : <PrimaryButton onPress={() => setRestartOpen(true)}>{t('results.startOver')}</PrimaryButton>}</FooterActions>}>
    <ResultDetailsList results={details ? results : issues} developerMode={developerMode} header={header} />
    <ConfirmDialog visible={restartOpen} title={t('results.startOverTitle')} body={t('results.startOverBody')}
      confirmLabel={t('results.startOver')} cancelLabel={t('common.cancel')}
      onDismiss={() => setRestartOpen(false)} onConfirm={() => { void discardImport().catch(() => setMessage(t('results.cleanupFailed'))); }} />
    <FolderFallbackSheet visible={folderOpen} title={t('results.openFolder')} subtitle={t('results.openFolderFallbackTitle')}
      helperText={t('results.openFolderFallback')} outputFolder={folder} canOpenFirstSavedItem={Boolean(firstSaved)}
      onDismiss={() => setFolderOpen(false)} onOpenFirstSavedItem={() => { void openFirstSaved(); }}
      onRetryOpenFolder={async () => { setFolderOpen(false); await openFolder(); }} onCopied={setMessage} />
    <ShareOutputSheet visible={shareOpen} results={results} onDismiss={() => setShareOpen(false)} onError={setMessage} />
    <Snackbar visible={Boolean(message)} onDismiss={() => setMessage(undefined)}>{message}</Snackbar>
  </WizardScreen>;
}

export function ResultDetailsList({ results, developerMode = false, header }: {
  results: readonly SaveFileResult[]; developerMode?: boolean; header?: React.ReactElement;
}) {
  return <FlatList data={results} keyExtractor={getResultRowKey} ListHeaderComponent={header}
    initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5} removeClippedSubviews={false}
    contentContainerStyle={styles.list} ItemSeparatorComponent={RowGap}
    renderItem={({ item, index }) => <ResultRow result={item} developerMode={developerMode} first={index === 0} last={index === results.length - 1} />} />;
}

function RowGap() {
  return <View style={styles.rowGap} />;
}

export const ResultRow = React.memo(function ResultRow({ result, developerMode = false, first = true, last = true }: {
  result: SaveFileResult; developerMode?: boolean; first?: boolean; last?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const uri = result.insertedUri ?? result.scannedUri;
  const verified = isMessageDateVerified(result);
  const approximate = result.timeZoneAssumed || result.dateAmbiguous || result.timestampSource === 'filename' || result.timestampSource === 'zip-entry';
  const date = formatSourceDate(result.timestampSource === 'capture' ? result.targetTimestampMillis :
    result.sourceDateIso ?? result.whatsAppDateIso ?? result.targetTimestampMillis ?? result.originalTimestampMillis,
    result.timestampSource === 'capture' ? 'second' : result.datePrecision, i18n.resolvedLanguage ?? 'en', result.timeZone);
  const outer = radius.card, inner = radius.segment;
  return <View style={[styles.row, {
    backgroundColor: surfaceRoles(theme).group,
    borderTopLeftRadius: first ? outer : inner, borderTopRightRadius: first ? outer : inner,
    borderBottomLeftRadius: last ? outer : inner, borderBottomRightRadius: last ? outer : inner
  }]}>
    <View style={styles.rowHeader}>
      <MediaThumbnail mediaType={result.mediaType} uri={uri} size={48} />
      <View style={styles.flex}>
        <Text variant="titleSmall" numberOfLines={2} style={textStyles.start}>{result.displayName ?? result.filename}</Text>
        <Text variant="bodySmall" style={[textStyles.start, { color: theme.colors.onSurfaceVariant }]}>
          {date ? approximate ? t('fileSelection.approximateDate', { date }) : date : t('fileSelection.noDate')}
        </Text>
      </View>
    </View>
    <View style={styles.badges}>
      <StatusBadge label={t(getResultStatusKey(result))} selected={result.ok} danger={!result.ok && result.outcome !== 'cancelled'} />
      <StatusBadge label={t(verified ? 'results.dateVerified' : 'results.dateNotVerified')} selected={verified} />
    </View>
    {!result.ok && result.outcome !== 'cancelled' ? <Text style={[textStyles.start, { color: theme.colors.error }]}>{t(errorMessageKey(pipelineErrorCode({ code: result.failureCode })))}</Text> : null}
    <Text variant="bodySmall" style={[textStyles.start, { color: theme.colors.onSurfaceVariant }]}>{t(result.outcome === 'skipped' ? 'results.fileAlreadySaved' : result.ok ? 'results.fileSaved' : result.outcome === 'cancelled' ? 'results.fileCancelled' : 'results.fileNotSaved')}</Text>
    {result.replacementWarning ? <Text style={textStyles.start}>{t('results.previousFileKept')}</Text> : null}
    <ExpandableTechnicalDetails collapsedTitle={t('evidence.why')} expandedTitle={t('common.hideTechnicalDetails')}>
      <DateEvidence result={result} />
      <FilePathText value={result.outputPath ?? result.insertedUri ?? t('common.none')} maxLines={4} />
      {developerMode && result.failureReason ? <Text>{result.failureReason}</Text> : null}
    </ExpandableTechnicalDetails>
  </View>;
});

const styles = StyleSheet.create({ header: { gap: spacing.card, paddingBottom: spacing.gap },
  list: { paddingBottom: spacing.section }, rowGap: { height: spacing.segmentGap },
  row: { paddingHorizontal: spacing.compactInner, paddingTop: spacing.compactInner, paddingBottom: spacing.tinyGap, gap: spacing.smallGap },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 }, badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  flex: { flex: 1, minWidth: 0, gap: 2 } });
