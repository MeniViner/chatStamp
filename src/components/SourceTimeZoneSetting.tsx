import React from 'react';
import { View } from 'react-native';
import { Button, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { canonicalSourceTimeZone } from '../lib/dateEvidence';

export function SourceTimeZoneSetting({ value, onSave }: {
  value?: string; onSave: (zone?: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = React.useState(value ?? '');
  const [saving, setSaving] = React.useState(false);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
  const canonical = canonicalSourceTimeZone(draft);
  const invalid = Boolean(draft.trim()) && !canonical;
  async function apply(zone?: string) {
    setSaving(true);
    try { await onSave(zone); } finally { setSaving(false); }
  }
  React.useEffect(() => { setDraft(value ?? ''); }, [value]);
  return <View style={{ padding: 16, gap: 8 }}>
    <Text variant="titleMedium">{t('evidence.zoneTitle')}</Text>
    <Text>{value ? t('evidence.confirmedZone', { zone: value }) : t('evidence.assumedZone', { zone: deviceZone })}</Text>
    <Text>{t('evidence.zoneHelp')}</Text>
    <TextInput mode="outlined" autoCapitalize="none" autoCorrect={false} value={draft} onChangeText={setDraft}
      label={t('evidence.zoneInput')} accessibilityLabel={t('evidence.zoneInput')} error={invalid} />
    {invalid ? <Text accessibilityRole="alert">{t('evidence.invalidZone')}</Text> : null}
    <Button disabled={saving || invalid || canonical === value} onPress={() => { void apply(canonical); }}>{t('evidence.applyZone')}</Button>
    {value !== deviceZone ? <Button disabled={saving} onPress={() => { void apply(deviceZone); }}>
      {t('evidence.useDeviceZone', { zone: deviceZone })}
    </Button> : null}
  </View>;
}
