import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { exportFolderIcons } from '../lib/outputOrganization';
import { useAppTheme } from '../theme/useAppTheme';
import { spacing } from '../theme/designTokens';
import type { ExportLayout, OutputOrganizationMode } from '../types/media';

type Kind = keyof typeof exportFolderIcons;
type TreeRow = { label: string; depth: number; icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'] };

export function FolderTreePreview({ mode, timestamped = false, selected = false, categories }: {
  mode: OutputOrganizationMode | ExportLayout;
  timestamped?: boolean;
  selected?: boolean;
  categories?: ReadonlySet<Kind>;
}) {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const color = selected ? colors.onSecondaryContainer : colors.onSurfaceVariant;
  const rows: TreeRow[] = [{ label: t('settings.folderTree.conversation'), depth: 0, icon: 'folder-outline' }];
  const add = (label: string, depth: number, icon: TreeRow['icon']) => rows.push({ label, depth, icon });
  let depth = 1;
  if (timestamped) add(t('settings.folderTree.datedExport'), depth++, 'folder-clock-outline');
  if (mode === 'by-sender' || mode === 'by-sender-and-type') add(t('settings.folderTree.sender'), depth++, 'folder-account-outline');
  if (mode === 'by-file-type') {
    (Object.keys(exportFolderIcons) as Kind[]).filter((kind) => categories?.has(kind)).slice(0, 3)
      .forEach((kind) => add(t(`outputFolders.${kind}`), depth, exportFolderIcons[kind]));
  } else if (mode === 'by-type' || mode === 'by-sender-and-type') {
    add(t('outputFolders.media'), depth, 'folder-image');
    add(t('outputFolders.documents'), depth, 'folder-file-outline');
  } else {
    add(t('settings.folderTree.files'), depth, 'file-multiple-outline');
  }
  return <View
    accessible accessibilityLabel={rows.map((row) => row.label).join(', ')}
    style={styles.tree}>
    {rows.map((row) => <View key={row.label} style={[styles.row, { paddingStart: row.depth * spacing.gap }]}>
      <MaterialCommunityIcons name={row.icon} size={17} color={color} importantForAccessibility="no" />
      <Text variant="bodySmall" style={{ color }}>{row.label}</Text>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  tree: { gap: spacing.tinyGap, paddingVertical: spacing.tinyGap },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.smallGap }
});
