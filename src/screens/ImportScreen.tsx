import React from 'react';
import { FlatList, StyleSheet } from 'react-native';
import { ActivityIndicator, Appbar, Searchbar, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { usePipelineStore } from '../store/pipelineStore';
import { chooseZip } from '../services/operationCoordinator';
import { useConversationStore } from '../store/conversationStore';
import { IconCircle, NavigationItem, PrimaryButton, textStyles } from '../components/AppUi';
import { WizardScreen } from './WizardScreen';
import { spacing } from '../theme/designTokens';
import { formatAppDate } from '../lib/localeDateFormat';
import { useAppTheme } from '../theme/useAppTheme';

export function ImportScreen({ onOpenWhatsAppGuide, onConversation }: {
  onOpenWhatsAppGuide: () => void;
  onConversation: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const openOverlay = usePipelineStore((state) => state.openOverlayStage);
  const items = useConversationStore((state) => state.items);
  const loaded = useConversationStore((state) => state.loaded);
  const [query, setQuery] = React.useState('');
  const filtered = items.filter((item) => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <WizardScreen stage="welcome" title={t(items.length ? 'library.title' : 'import.heroTitle')}
    actions={<>
      <Appbar.Action icon="help-circle-outline" accessibilityLabel={t('import.openGuide')} onPress={onOpenWhatsAppGuide} />
      <Appbar.Action icon="history" accessibilityLabel={t('history.title')} onPress={() => openOverlay('history')} />
      <Appbar.Action icon="cog-outline" accessibilityLabel={t('settings.title')} onPress={() => openOverlay('settings')} />
    </>}
    footer={<PrimaryButton icon="folder-zip-outline" onPress={() => { void chooseZip(); }}>{t('import.chooseZip')}</PrimaryButton>}>
    <NavigationItem icon="share-variant-outline" title={t('import.shareTitle')} description={t('import.shareBody')} onPress={onOpenWhatsAppGuide} />
    <NavigationItem icon="help-circle-outline" title={t('import.openGuide')} onPress={onOpenWhatsAppGuide} />
    <NavigationItem icon="history" title={t('history.title')} description={t('history.subtitle')} onPress={() => openOverlay('history')} />
    <NavigationItem icon="cog-outline" title={t('settings.title')} onPress={() => openOverlay('settings')} />
    {items.length >= 4 ? <Searchbar value={query} onChangeText={setQuery} placeholder={t('library.search')}
      accessibilityLabel={t('library.search')} style={styles.search} /> : null}
    <FlatList data={filtered} keyExtractor={(item) => item.id} keyboardShouldPersistTaps="handled"
      contentContainerStyle={filtered.length ? styles.rows : styles.empty}
      renderItem={({ item }) => <NavigationItem icon="message-outline" title={item.name}
        description={item.lastExportedMessageDate ? t('library.lastExport', {
          date: formatAppDate(item.lastExportedMessageDate, i18n.resolvedLanguage ?? 'en', 'UTC')
        }) : undefined} onPress={() => onConversation(item.id)} />}
      ListEmptyComponent={!loaded ? <ActivityIndicator /> : items.length ? <Text>{t('viewer.transcriptNoMatches')}</Text> : <>
        <IconCircle icon="message-text-outline" size={68} />
        <Text variant="titleLarge" style={styles.center}>{t('library.emptyTitle')}</Text>
        <Text variant="bodyMedium" style={[textStyles.start, styles.center, { color: theme.colors.onSurfaceVariant }]}>{t('library.emptyBody')}</Text>
      </>} />
  </WizardScreen>;
}

const styles = StyleSheet.create({
  rows: { gap: spacing.tinyGap, paddingBottom: spacing.card },
  empty: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.smallGap, padding: spacing.card },
  center: { textAlign: 'center' },
  search: { marginBottom: spacing.smallGap }
});
