import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { canonicalSourceTimeZone } from '../lib/dateEvidence';
import { getChatStampNativeModule } from '../native/chatStampNativeModule';
import { ListGroup, OptionChoiceCard, SecondaryButton, textStyles } from './AppUi';
import { spacing } from '../theme/designTokens';

export function SourceTimeZoneSetting({ value, onSave }: {
  value?: string; onSave: (zone?: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState('');
  const [zones, setZones] = React.useState<string[]>();
  const [failed, setFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const saveInProgress = React.useRef(false);
  const [attempt, setAttempt] = React.useState(0);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
  React.useEffect(() => {
    let current = true;
    setFailed(false);
    Promise.resolve().then(() => getChatStampNativeModule().getIanaTimeZonesAsync()).then(
      (entries) => { if (current) setZones(entries); },
      () => { if (current) setFailed(true); }
    );
    return () => { current = false; };
  }, [attempt]);
  const terms = query.trim().toLowerCase().replace(/_/g, ' ').split(/\s+/).filter(Boolean);
  const matches = (zones ?? []).filter((zone) => terms.every((term) => zone.toLowerCase().replace(/_/g, ' ').includes(term)));
  async function apply(zone?: string) {
    if (saveInProgress.current) return;
    saveInProgress.current = true;
    setSaving(true);
    try { await onSave(zone); } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }
  return <FlatList
    keyboardShouldPersistTaps="handled" data={matches} keyExtractor={(zone) => zone}
    contentContainerStyle={styles.content}
    ListHeaderComponent={<View style={styles.content}>
      <Text variant="bodySmall" style={textStyles.start}>{t('evidence.zoneHelp')}</Text>
      <ListGroup>
        <OptionChoiceCard title={t('evidence.followDeviceZone')} description={deviceZone} icon="cellphone"
          selected={!value} disabled={saving} onPress={() => void apply()} />
      </ListGroup>
      <TextInput mode="outlined" autoCapitalize="none" autoCorrect={false} value={query} onChangeText={setQuery}
        label={t('evidence.zoneSearch')} accessibilityLabel={t('evidence.zoneSearch')} />
    </View>}
    ListEmptyComponent={failed
      ? <SecondaryButton icon="refresh" onPress={() => setAttempt((current) => current + 1)}>{t('common.tryAgain')}</SecondaryButton>
      : zones ? <Text variant="bodyMedium" style={textStyles.start}>{t('evidence.noZones')}</Text> : <ActivityIndicator />}
    renderItem={({ item }) => <ListGroup>
      <OptionChoiceCard title={item} selected={item === value} disabled={saving}
        onPress={() => {
          const zone = canonicalSourceTimeZone(item);
          if (zone) void apply(zone);
        }} />
    </ListGroup>}
  />;
}

const styles = StyleSheet.create({
  content: { gap: spacing.smallGap, paddingBottom: spacing.compactInner }
});
