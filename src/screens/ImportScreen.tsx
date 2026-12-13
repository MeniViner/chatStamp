import { displayOutputChatName } from '../lib/outputOrganization';
import React from 'react';
import { FlatList, StyleSheet } from 'react-native';
import { ActivityIndicator, Appbar, Searchbar, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { usePipelineStore } from '../store/pipelineStore';
import { chooseZip } from '../services/operationCoordinator';
import { useConversationStore } from '../store/conversationStore';
import { IconCircle, ListItem, PrimaryButton, textStyles } from '../components/AppUi';
import { WizardScreen } from './WizardScreen';
import { spacing } from '../theme/designTokens';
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
  const date = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'en', {
    dateStyle: 'short', timeZone: 'UTC'
  }), [i18n.resolvedLanguage]);
  const filtered = items.map((item) => ({ ...item, name: displayOutputChatName(item.name, t('outputFolders.importedChat')) }))
    .filter((item) => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <WizardScreen stage="welcome" titleMode="none" title={t('library.title')}
    actions={<>
      <Appbar.Action icon="help-circle-outline" accessibilityLabel={t('import.openGuide')} onPress={onOpenWhatsAppGuide} />
      <Appbar.Action icon="history" accessibilityLabel={t('history.title')} onPress={() => openOverlay('history')} />
      <Appbar.Action icon="cog-outline" accessibilityLabel={t('settings.title')} onPress={() => openOverlay('settings')} />
    </>}
    footer={<PrimaryButton icon="folder-zip-outline" onPress={() => { void chooseZip(); }}>{t('import.chooseZip')}</PrimaryButton>}>
    <Text accessibilityRole="header" variant="titleLarge" style={[textStyles.start, styles.heading]}>{t('library.title')}</Text>
    {items.length ? <ListItem compact icon="whatsapp" title={t('import.shareTitle')} onPress={onOpenWhatsAppGuide} /> : null}
    {items.length >= 4 || query.length > 0 ? <Searchbar value={query} onChangeText={setQuery} placeholder={t('library.search')}
      accessibilityLabel={t('library.search')} style={styles.search} /> : null}
    <FlatList data={filtered} keyExtractor={(item) => item.id} keyboardShouldPersistTaps="handled"
      contentContainerStyle={filtered.length ? styles.rows : styles.empty}
      renderItem={({ item }) => <ListItem compact icon="message-outline" title={item.name}
        description={[item.messageClock === undefined ? '' : date.format(item.messageClock),
          item.preview].filter(Boolean).map((part) => `\u2068${part}\u2069`).join(' · ')} onPress={() => onConversation(item.id)} />}
      ListEmptyComponent={!loaded ? <ActivityIndicator /> : items.length ? <Text>{t('viewer.transcriptNoMatches')}</Text> : <>
        <IconCircle icon="message-text-outline" size={44} />
        <Text variant="bodyMedium" style={[textStyles.start, styles.center, { color: theme.colors.onSurfaceVariant }]}>{t('library.emptyBody')}</Text>
      </>} />
  </WizardScreen>;
}

const styles = StyleSheet.create({
  heading: { paddingBottom: spacing.tinyGap },
  rows: { gap: spacing.tinyGap, paddingBottom: spacing.card },
  empty: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.smallGap, padding: spacing.card },
  center: { textAlign: 'center' },
  search: { marginBottom: spacing.smallGap }
});
