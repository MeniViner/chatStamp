import React from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { ActivityIndicator, IconButton, Menu, Snackbar, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PrimaryButton } from '../components/AppUi';
import { TranscriptReader } from '../components/TranscriptReader';
import { MediaViewer, useSharedMediaAudio, useViewerVideoController } from '../components/MediaViewer';
import { loadArchive, removeConversation } from '../store/conversationStore';
import { displayOutputChatName } from '../lib/outputOrganization';
import type { ArchivedConversation, ArchivedOutput } from '../lib/conversationArchive';
import type { MediaCellItem } from '../components/MediaSelectionList';
import { WizardScreen } from './WizardScreen';

export function ConversationScreen({ id, onClose, onExports }: {
  id: string; onClose: () => void; onExports: () => void;
}) {
  const { t } = useTranslation();
  const [archive, setArchive] = React.useState<ArchivedConversation | null>();
  const [menu, setMenu] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [media, setMedia] = React.useState<MediaCellItem>();
  const video = useViewerVideoController();
  const audio = useSharedMediaAudio();
  React.useEffect(() => {
    let active = true;
    void loadArchive(id).then((value) => { if (active) setArchive(value ?? null); }, () => { if (active) setArchive(null); });
    return () => { active = false; };
  }, [id]);
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);
  function closeMedia() {
    audio.stop(); video.request(null); setMedia(undefined);
  }
  const name = archive ? displayOutputChatName(archive.name, t('outputFolders.importedChat')) : t('library.title');
  function openMedia(output: ArchivedOutput, sender: string, dateLabel: string) {
    setMedia({ id: output.uri, uri: output.uri, filename: output.filename, mediaType: output.mediaType ?? 'document',
      dateLabel, sender, dateBadge: 'known', dayKey: null });
    if (output.mediaType === 'video') video.request({ fileId: output.uri, uri: output.uri });
  }
  function renderScreen(actions: React.ReactNode, reader: React.ReactNode, shared: boolean, toggleShared?: () => void) {
    return <WizardScreen stage="history" title={name} titleMode="compact" onBack={onClose}
      actions={archive ? <>{actions}<Menu visible={menu} onDismiss={() => setMenu(false)} anchor={
        <IconButton icon="dots-vertical" accessibilityLabel={t('history.actions')} onPress={() => setMenu(true)} />}>
        <Menu.Item leadingIcon={shared ? 'message-text-outline' : 'image-multiple-outline'}
          title={t(shared ? 'library.view' : 'library.sharedMedia')} onPress={() => { setMenu(false); toggleShared?.(); }} />
        <Menu.Item leadingIcon="history" title={t('history.title')} onPress={() => { setMenu(false); onExports(); }} />
        <Menu.Item leadingIcon="archive-remove-outline" title={t('library.removeConversation')} onPress={() => { setMenu(false); setConfirm(true); }} />
      </Menu></> : undefined}>
      {reader}
      {archive ? <ConfirmDialog visible={confirm} title={t('library.removeConversation')} body={t('library.removeConversationBody')}
        confirmLabel={t('library.remove')} cancelLabel={t('common.cancel')} destructive busy={busy}
        onDismiss={() => setConfirm(false)} onConfirm={() => {
          setBusy(true);
          void removeConversation(id).then(onClose, () => { setNotice(t('history.deletionUnknown')); setConfirm(false); })
            .finally(() => setBusy(false));
        }} /> : null}
      {archive === null ? <PrimaryButton onPress={onClose}>{t('common.close')}</PrimaryButton> : null}
      <MediaViewer items={media ? [media] : []} currentId={media?.id ?? null} onDismiss={closeMedia}
        onPage={() => undefined} selectedIds={new Set()} video={video} audio={audio} />
      <Snackbar visible={Boolean(notice)} onDismiss={() => setNotice('')}>{notice}</Snackbar>
    </WizardScreen>;
  }
  return archive ? <TranscriptReader archive={archive} onOpenMedia={openMedia} renderScreen={renderScreen} />
    : renderScreen(null, <View style={styles.empty}>{archive === undefined
      ? <ActivityIndicator accessibilityLabel={t('viewer.transcriptLoading')} />
      : <Text>{t('library.unavailable')}</Text>}</View>, false);
}
const styles = StyleSheet.create({ empty: { flex: 1, justifyContent: 'center', alignItems: 'center' } });
