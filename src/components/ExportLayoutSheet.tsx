import React from 'react';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { displayExportPath, exportFolderIcons } from '../lib/outputOrganization';
import { useAppTheme } from '../theme/useAppTheme';
import type { ExportLayout, OutputOrganizationMode } from '../types/media';
import { FilePathText, ListGroup, OptionChoiceCard, PrimaryButton, textStyles } from './AppUi';
import { PremiumBottomSheet } from './BottomSheet';
import { FolderTreePreview } from './FolderTreePreview';

type Props = {
  visible: boolean;
  path: string;
  count: number;
  layout?: ExportLayout;
  alternateLayout?: OutputOrganizationMode;
  timestamped?: boolean;
  categories: ReadonlySet<keyof typeof exportFolderIcons>;
  needsFolder: boolean;
  busy: boolean;
  failed: boolean;
  onSelect: (layout?: ExportLayout) => void;
  onDismiss: () => void;
  onSave: () => void;
};

export function ExportLayoutSheet({
  visible, path, count, layout, alternateLayout, timestamped, categories, needsFolder,
  busy, failed, onSelect, onDismiss, onSave
}: Props) {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  return <PremiumBottomSheet visible={visible} title={t('exportLayout.title')} subtitle={t('exportLayout.selected', { count })} onDismiss={onDismiss}
    footer={<PrimaryButton icon={needsFolder ? 'folder-plus-outline' : 'content-save-outline'} onPress={onSave}
      loading={busy} disabled={busy || count === 0}>{t(needsFolder ? 'exportLayout.chooseFolder' : 'exportLayout.save')}</PrimaryButton>}>
    <FilePathText value={displayExportPath(path)} maxLines={2} />
    <ListGroup>
      <OptionChoiceCard icon="folder-outline" title={t('exportLayout.together')}
        selected={layout === 'all-in-one'} disabled={busy} onPress={() => onSelect('all-in-one')}>
        <FolderTreePreview mode="all-in-one" timestamped={timestamped} selected={layout === 'all-in-one'} />
      </OptionChoiceCard>
      <OptionChoiceCard icon="folder-multiple-outline" title={t('exportLayout.grouped')}
        selected={layout === 'by-file-type'} disabled={busy} onPress={() => onSelect('by-file-type')}>
        <FolderTreePreview mode="by-file-type" timestamped={timestamped} selected={layout === 'by-file-type'} categories={categories} />
      </OptionChoiceCard>
      {alternateLayout ? <OptionChoiceCard icon="file-tree-outline" title={t(`settings.organizationModes.${alternateLayout}.title`)}
        selected={layout === undefined} disabled={busy} onPress={() => onSelect(undefined)}>
        <FolderTreePreview mode={alternateLayout} timestamped={timestamped} selected={layout === undefined} />
      </OptionChoiceCard> : null}
    </ListGroup>
    {needsFolder || failed ? <Text variant="bodySmall" accessibilityRole={failed ? 'alert' : undefined}
      style={[textStyles.start, { color: failed ? colors.error : colors.onSurfaceVariant }]}>
      {t(failed ? 'exportLayout.folderFailed' : 'exportLayout.folderSetup')}
    </Text> : null}
  </PremiumBottomSheet>;
}
