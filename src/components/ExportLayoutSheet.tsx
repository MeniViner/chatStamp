import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { displayExportPath, exportFolderIcons } from '../lib/outputOrganization';
import { useAppTheme } from '../theme/useAppTheme';
import { spacing } from '../theme/designTokens';
import type { ExportLayout, OutputOrganizationMode } from '../types/media';
import { FilePathText, ListGroup, OptionChoiceCard, PrimaryButton, textStyles } from './AppUi';
import { PremiumBottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  path: string;
  count: number;
  layout?: ExportLayout;
  alternateLayout?: OutputOrganizationMode;
  categories: ReadonlySet<keyof typeof exportFolderIcons>;
  needsFolder: boolean;
  busy: boolean;
  failed: boolean;
  onSelect: (layout?: ExportLayout) => void;
  onDismiss: () => void;
  onSave: () => void;
};

export function ExportLayoutSheet({
  visible, path, count, layout, alternateLayout, categories, needsFolder,
  busy, failed, onSelect, onDismiss, onSave
}: Props) {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const color = layout === 'by-file-type' ? colors.onSecondaryContainer : colors.onSurfaceVariant;
  return <PremiumBottomSheet visible={visible} title={t('exportLayout.title')} subtitle={t('exportLayout.selected', { count })} onDismiss={onDismiss}
    footer={<PrimaryButton icon={needsFolder ? 'folder-plus-outline' : 'content-save-outline'} onPress={onSave}
      loading={busy} disabled={busy || count === 0}>{t(needsFolder ? 'exportLayout.chooseFolder' : 'exportLayout.save')}</PrimaryButton>}>
    <FilePathText value={displayExportPath(path)} maxLines={2} />
    <ListGroup>
      <OptionChoiceCard icon="folder-outline" title={t('exportLayout.together')} description={t('exportLayout.togetherBody')}
        selected={layout === 'all-in-one'} disabled={busy} onPress={() => onSelect('all-in-one')} />
      <OptionChoiceCard icon="folder-multiple-outline" title={t('exportLayout.grouped')} description={t('exportLayout.groupedBody')}
        selected={layout === 'by-file-type'} disabled={busy} onPress={() => onSelect('by-file-type')}>
        <View style={styles.categories}>
          {(Object.keys(exportFolderIcons) as (keyof typeof exportFolderIcons)[]).filter((kind) => categories.has(kind)).map((kind) =>
            <View key={kind} style={styles.category}>
              <MaterialCommunityIcons name={exportFolderIcons[kind]} size={18} color={color} importantForAccessibility="no" />
              <Text variant="labelSmall" style={{ color }}>{t(`outputFolders.${kind}`)}</Text>
            </View>
          )}
        </View>
      </OptionChoiceCard>
      {alternateLayout ? <OptionChoiceCard icon="file-tree-outline" title={t(`settings.organizationModes.${alternateLayout}.title`)}
        selected={layout === undefined} disabled={busy} onPress={() => onSelect(undefined)} /> : null}
    </ListGroup>
    {needsFolder || failed ? <Text variant="bodySmall" accessibilityRole={failed ? 'alert' : undefined}
      style={[textStyles.start, { color: failed ? colors.error : colors.onSurfaceVariant }]}>
      {t(failed ? 'exportLayout.folderFailed' : 'exportLayout.folderSetup')}
    </Text> : null}
  </PremiumBottomSheet>;
}

const styles = StyleSheet.create({
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.smallGap },
  category: { flexDirection: 'row', alignItems: 'center', gap: spacing.tinyGap }
});
