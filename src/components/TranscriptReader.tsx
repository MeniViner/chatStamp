import React from 'react';
import { Pressable, FlatList, StyleSheet, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ActivityIndicator, Button, IconButton, Text } from 'react-native-paper';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { readTranscriptPage, searchTranscriptSections, type TranscriptSearch, type TranscriptPage } from '../services/transcriptReader';
import { indexColonFilenames } from '../lib/chatParser';
import { usePipelineStore } from '../store/pipelineStore';
import { senderColorIndex, toTranscriptEntries, transcriptSenders, type TranscriptEntry } from '../lib/transcriptMessages';
import { useAppTheme } from '../theme/useAppTheme';
import { radius, spacing } from '../theme/designTokens';
import { surfaceRoles } from './AppUi';
import { PremiumBottomSheet } from './BottomSheet';
import { confirmSelf, loadArchive, useConversationStore } from '../store/conversationStore';
import { resolveSelf, type ArchivedConversation, type ArchivedOutput } from '../lib/conversationArchive';
import { archiveMediaResolver, type MediaResolution } from '../lib/archiveMedia';
import { getChatStampNativeModule } from '../native/chatStampNativeModule';
import { getThumbnail } from '../native/mediaPreviews';

type Props = { uri: string; filename: string } | {
  archive: ArchivedConversation;
  renderScreen?: (actions: React.ReactNode, reader: React.ReactNode, shared: boolean, toggleShared: () => void) => React.ReactElement;
  onOpenMedia: (output: ArchivedOutput, sender: string, dateLabel: string) => void;
};
type MessageEntry = Extract<TranscriptEntry, { kind: 'message' }>;

/** Name colors tuned separately for light and dark surfaces. */
const senderPalettes = {
  light: ['#1565c0', '#c2410c', '#2e7d32', '#ad1457', '#6a1b9a', '#8d6e00', '#00796b', '#c62828'],
  dark: ['#8ab4f8', '#ffb38a', '#a5d6a7', '#f48fb1', '#ce93d8', '#ffd54f', '#80cbc4', '#ef9a9a']
} as const;

export function TranscriptReader(props: Props) {
  return 'archive' in props ? <ArchivedTranscript key={props.archive.id} {...props} /> : <TranscriptDocument key={props.uri} {...props} />;
}

function TranscriptDocument({ uri, filename }: Extract<Props, { uri: string }>) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const [position, setPosition] = React.useState({ offset: 0, previous: [] as number[] });
  const [page, setPage] = React.useState<TranscriptPage>();
  const [failed, setFailed] = React.useState(false), [retry, setRetry] = React.useState(0);
  const conversationId = usePipelineStore((state) => state.conversation?.conversationId);
  const [searching, setSearching] = React.useState(false), [query, setQuery] = React.useState('');
  React.useEffect(() => {
    let alive = true;
    setPage(undefined); setFailed(false);
    void readTranscriptPage(uri, position.offset).then((result) => {
      if (alive) setPage(result);
    }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [position.offset, retry, uri]);
  const current = page?.offset === position.offset ? page : undefined;
  const files = usePipelineStore((state) => state.mediaFiles);
  const colonFiles = React.useMemo(() => indexColonFilenames(files), [files]);
  const entries = React.useMemo(() => current ? toTranscriptEntries(current.text, colonFiles) : [], [current, colonFiles]);
  const [conversation, setConversation] = React.useState<ArchivedConversation>();
  React.useEffect(() => {
    let active = true;
    if (conversationId) void loadArchive(conversationId).then((archive) => { if (active) setConversation(archive); }).catch(() => undefined);
    return () => { active = false; };
  }, [conversationId]);
  const senders = React.useMemo(() => transcriptSenders(conversation?.messages.map((message) => message.entry) ?? entries), [conversation, entries]);
  const identity = useTranscriptIdentity(senders, conversation?.id, conversation?.self);
  const me = identity.me;
  const needle = query.trim().toLocaleLowerCase();
  const searchAll = Boolean(needle && current && (current.offset > 0 || current.nextOffset !== null));
  const [searchResult, setSearchResult] = React.useState<{ query: string; result?: TranscriptSearch; error?: boolean }>();
  React.useEffect(() => {
    if (!searchAll) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchTranscriptSections(uri, needle, () => cancelled).then(result => {
        if (!cancelled) setSearchResult({ query: needle, result });
      }, () => { if (!cancelled) setSearchResult({ query: needle, error: true }); });
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [needle, searchAll, uri, retry]);
  const searchState = searchResult?.query === needle ? searchResult : undefined;
  const visible = React.useMemo(() => needle
    ? entries.filter((entry) => entry.kind !== 'day' && `${entry.kind === 'message' ? entry.sender : ''} ${entry.body}`.toLocaleLowerCase().includes(needle))
    : entries, [entries, needle]);
  const [openedHit, setOpenedHit] = React.useState<{ offset: number; excerpt: string }>();
  const previous = position.previous.length > 0;
  const palette = senderPalettes[theme.dark ? 'dark' : 'light'];

  const renderEntry = React.useCallback(({ item }: { item: TranscriptEntry }) => {
    if (item.kind === 'day') return <View style={styles.center}>
      <View style={[styles.dayPill, { backgroundColor: surfaceRoles(theme).raised }]}>
        <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>{item.date}</Text>
      </View>
    </View>;
    if (item.kind === 'system') return <View style={styles.center}>
      <Text variant="bodySmall" selectable style={[styles.system, { color: theme.colors.onSurfaceVariant, backgroundColor: surfaceRoles(theme).low }]}>
        {item.body}
      </Text>
    </View>;
    if (item.kind === 'text') return <Text selectable style={[styles.plain, { color: theme.colors.onSurface }]}>{item.body}</Text>;
    return <MessageBubble entry={item} mine={item.sender === me} showName={needle ? true : item.startsRun}
      nameColor={palette[senderColorIndex(item.sender, palette.length)]} />;
  }, [me, needle, palette, theme]);

  if (failed) return <View style={styles.status}>
    <Text accessibilityRole="alert" style={styles.centerText}>{t('viewer.transcriptError')}</Text>
    <Button mode="contained-tonal" onPress={() => setRetry((value) => value + 1)}>{t('viewer.transcriptRetry')}</Button>
  </View>;
  if (!current) return <View style={styles.status}><ActivityIndicator accessibilityLabel={t('viewer.transcriptLoading')} /></View>;

  return <View style={styles.reader}>
    {identity.sheet}
    {current.continued ? <Text variant="bodySmall" style={styles.centerText}>{t('viewer.transcriptContinued')}</Text> : null}
    {!searching && openedHit?.offset === current.offset ? <View style={styles.hit}>
      <Text variant="labelMedium">{t('viewer.transcriptSearchResult')}</Text>
      <Text selectable>{openedHit.excerpt}</Text>
    </View> : null}
    {entries.length || current.offset > 0 || current.nextOffset !== null ? <View style={styles.toolbar}>
      {searching ? <View style={[styles.search, { backgroundColor: surfaceRoles(theme).raised }]}>
        <MaterialCommunityIcons name="magnify" size={20} color={theme.colors.onSurfaceVariant} importantForAccessibility="no" />
        <TextInput value={query} maxLength={200} onChangeText={setQuery} autoFocus placeholder={t('viewer.transcriptSearch')}
          placeholderTextColor={theme.colors.onSurfaceVariant} accessibilityLabel={t('viewer.transcriptSearch')}
          style={[styles.searchInput, { color: theme.colors.onSurface }]} />
        <IconButton icon="close" size={24} style={styles.touchTarget} accessibilityLabel={t('common.close')} onPress={() => { setQuery(''); setSearching(false); }} />
      </View> : <>
        <View style={styles.flex} />
        {identity.action}
        <IconButton icon="magnify" accessibilityLabel={t('viewer.transcriptSearch')} onPress={() => { setOpenedHit(undefined); setSearching(true); }} />
      </>}
    </View> : null}
    {needle && !searchAll ? <Text variant="labelMedium" accessibilityLiveRegion="polite" style={[styles.matches, { color: theme.colors.onSurfaceVariant }]}>
      {t(visible.length ? 'viewer.transcriptMatches' : 'viewer.transcriptNoMatches', { count: visible.length })}
    </Text> : null}
    {searchAll ? searchState?.error ? <Button onPress={() => { setSearchResult(undefined); setRetry(value => value + 1); }}>{t('viewer.transcriptRetry')}</Button>
      : !searchState?.result ? <ActivityIndicator accessibilityLabel={t('viewer.transcriptLoading')} />
      : <FlatList data={searchState.result.hits} keyExtractor={hit => String(hit.section)} style={styles.flex}
          ListEmptyComponent={<Text accessibilityLiveRegion="polite">{t('viewer.transcriptNoMatches')}</Text>}
          renderItem={({ item }) => <Pressable accessibilityRole="button" style={styles.hit} onPress={() => {
            const offsets = searchState.result!.offsets;
            setPosition({ offset: offsets[item.section - 1], previous: offsets.slice(0, item.section - 1) });
            setOpenedHit({ offset: offsets[item.section - 1], excerpt: item.excerpt });
            setQuery(''); setSearching(false);
          }}>
            <Text variant="labelLarge">{t('viewer.transcriptSection', { current: item.section })}</Text>
            <Text>{item.excerpt}</Text>
          </Pressable>} />
      : entries.length ? <FlatList key={current.offset} data={visible} keyExtractor={(entry) => entry.key} renderItem={renderEntry}
      style={styles.flex} contentContainerStyle={styles.content} accessibilityLabel={filename} nestedScrollEnabled
      initialNumToRender={24} maxToRenderPerBatch={24} windowSize={9} keyboardShouldPersistTaps="handled" />
      : <View style={styles.status}><Text selectable style={[styles.centerText, { color: theme.colors.onSurfaceVariant }]}>{t('viewer.transcriptEmpty')}</Text></View>}
    {!searchAll ? <View style={[styles.footer, { borderTopColor: theme.colors.outlineVariant }]}>
      {previous || current.nextOffset !== null ? <>
        <Text variant="labelMedium" style={[styles.centerText, { color: theme.colors.onSurfaceVariant }]}>{t('viewer.transcriptSection', { current: position.previous.length + 1 })}</Text>
        <View style={styles.controls}>
          <Button mode="outlined" style={styles.button} contentStyle={styles.buttonContent} disabled={!previous} onPress={() => setPosition((value) => value.offset !== current.offset ? value : ({
            offset: value.previous[value.previous.length - 1] ?? 0, previous: value.previous.slice(0, -1),
          }))}>{t('viewer.transcriptPreviousSection')}</Button>
          <Button mode="contained-tonal" style={styles.button} contentStyle={styles.buttonContent} disabled={current.nextOffset === null} onPress={() => {
            const nextOffset = current.nextOffset;
            if (nextOffset !== null) setPosition((value) => value.offset !== current.offset ? value : ({ offset: nextOffset, previous: [...value.previous, value.offset] }));
          }}>{t('viewer.transcriptNextSection')}</Button>
        </View>
      </> : null}
      {current.nextOffset === null ? <Text variant="labelMedium" style={[styles.centerText, { color: theme.colors.onSurfaceVariant }]}>{t('viewer.transcriptEnd')}</Text> : null}
    </View> : null}
  </View>;
}

const MessageBubble = React.memo(function MessageBubble({ entry, mine, showName, nameColor, media }: {
  entry: MessageEntry; mine: boolean; showName: boolean; nameColor: string; media?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const background = mine ? theme.colors.primaryContainer : surfaceRoles(theme).raised;
  const foreground = mine ? theme.colors.onPrimaryContainer : theme.colors.onSurface;
  const tail = entry.startsRun ? 4 : radius.bubble;
  // The name is only drawn on the first bubble of a run, so screen readers get it on every bubble.
  const content = entry.attachment
    ? [`${t('viewer.transcriptAttachment')} ${entry.attachment}`, entry.caption].filter(Boolean).join(', ')
    : entry.body;
  return <View style={[styles.bubbleRow, mine ? styles.mineRow : null, entry.startsRun ? styles.runStart : null]}>
    <View accessible={media === undefined} accessibilityLabel={`${entry.sender}, ${entry.time}: ${content}`} style={[styles.bubble, {
      backgroundColor: background,
      borderTopStartRadius: mine ? radius.bubble : tail,
      borderTopEndRadius: mine ? tail : radius.bubble
    }]}>
      {showName && !mine ? <Text variant="labelLarge" numberOfLines={1} style={[styles.sender, { color: nameColor }]}>{entry.sender}</Text> : null}
      {media ?? (entry.attachment ? <View style={[styles.attachment, { backgroundColor: mine ? theme.colors.primary + '1f' : surfaceRoles(theme).low }]}>
        <MaterialCommunityIcons name="paperclip" size={18} color={foreground} importantForAccessibility="no" />
        <Text variant="bodyMedium" numberOfLines={2} ellipsizeMode="middle" selectable style={[styles.attachmentName, { color: foreground }]}>{entry.attachment}</Text>
      </View> : null)}
      {entry.caption ? <Text selectable style={[styles.body, { color: foreground }]}>{entry.caption}</Text> : null}
      {entry.attachment ? null : <Text selectable style={[styles.body, { color: foreground }, entry.omitted ? styles.omitted : null]}>{entry.body}</Text>}
      <Text variant="labelSmall" style={[styles.time, { color: mine ? theme.colors.onPrimaryContainer : theme.colors.onSurfaceVariant }]}>{entry.time}</Text>
    </View>
  </View>;
});

function useTranscriptIdentity(senders: readonly string[], id?: string, stored?: string) {
  const { t } = useTranslation();
  const globalName = useConversationStore((state) => state.confirmedName);
  const [selected, setSelected] = React.useState<string>();
  const [open, setOpen] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const me = resolveSelf(senders, selected ?? stored, globalName);
  const theme = useAppTheme();
  const [filter, setFilter] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const choose = async (sender: string) => {
    if (saving) return;
    setSaving(true);
    try {
      if (id) await confirmSelf(id, sender);
      setSelected(sender);
      setOpen(false);
    } catch { setFailed(true); }
    finally { setSaving(false); }
  };
  const action = senders.length ? <IconButton style={styles.touchTarget} icon={me ? 'account-check-outline' : 'account-question-outline'}
    accessibilityLabel={t('library.identity')} onPress={() => { setFilter(''); setFailed(false); setOpen(true); }} /> : null;
  const sheet = open ? <PremiumBottomSheet visible expanded={senders.length >= 8} title={t('library.identity')} onDismiss={() => { if (!saving) setOpen(false); }}>
    {failed ? <Text accessibilityRole="alert">{t('library.identityError')}</Text> : null}
    {senders.length >= 8 ? <TextInput accessibilityLabel={t('library.findParticipant')}
      placeholder={t('library.findParticipant')} placeholderTextColor={theme.colors.onSurfaceVariant}
      value={filter} onChangeText={setFilter} style={[styles.hit, { color: theme.colors.onSurface }]} /> : null}
    {senders.filter((sender) => sender.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())).map((sender) =>
      <Pressable key={sender} accessibilityRole="radio" accessibilityLabel={sender} disabled={saving}
        accessibilityState={{ checked: sender === me, disabled: saving }} style={styles.participant}
        onPress={() => { void choose(sender); }}>
        <MaterialCommunityIcons name={sender === me ? 'radiobox-marked' : 'radiobox-blank'} size={24}
          color={sender === me ? theme.colors.primary : theme.colors.onSurfaceVariant} />
        <Text style={styles.flex}>{sender}</Text>
      </Pressable>)}
  </PremiumBottomSheet> : null;
  return { me, action, sheet };
}

function ArchivedTranscript({ archive, onOpenMedia, renderScreen }: Extract<Props, { archive: ArchivedConversation }>) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const [searching, setSearching] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [focused, setFocused] = React.useState<string>();
  const senderNames = React.useMemo(() => transcriptSenders(archive.messages.map((message) => message.entry)), [archive.messages]);
  const identity = useTranscriptIdentity(senderNames, archive.id, archive.self);
  const locale = i18n.resolvedLanguage ?? 'en';
  const entries = React.useMemo(() => {
    const rows: TranscriptEntry[] = [];
    const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
    let day: string | undefined, sender: string | undefined;
    for (const message of archive.messages) {
      const date = message.clock === undefined ? message.date : formatter.format(message.clock);
      if (date && day !== date) {
        rows.push({ kind: 'day', key: `d-${message.entry.key}`, date });
        day = date;
        sender = undefined;
      }
      const entry = message.entry;
      rows.push(entry.kind === 'message' ? { ...entry, startsRun: entry.sender !== sender } : entry);
      sender = entry.kind === 'message' ? entry.sender : undefined;
    }
    return rows;
  }, [archive.messages, locale]);
  const [shared, setShared] = React.useState(false);
  const latestOpen = React.useRef<symbol | undefined>(undefined);
  const session = usePipelineStore((state) => state.conversation);
  const files = usePipelineStore((state) => state.mediaFiles);
  const resolve = React.useMemo(() => archiveMediaResolver(archive,
    (uri) => getChatStampNativeModule().probeArchiveMediaAsync(uri), session, files), [archive, files, session]);
  const sharedEntries = React.useMemo(() => shared
    ? archive.messages.filter((message) => message.attachments.length).map((message) => message.entry)
    : entries, [archive.messages, entries, shared]);
  const byKey = React.useMemo(() => new Map(archive.messages.map((message) => [message.entry.key, message])), [archive.messages]);
  const needle = query.trim().toLocaleLowerCase();
  const hits = React.useMemo(() => needle ? entries.filter((entry) => entry.kind !== 'day'
    && `${entry.kind === 'message' ? entry.sender : ''} ${entry.body}`.toLocaleLowerCase().includes(needle)) : [], [entries, needle]);
  const list = React.useRef<FlatList<TranscriptEntry>>(null);
  const pending = React.useRef<number | null>(null);
  function jump(entry: TranscriptEntry) {
    pending.current = entries.indexOf(entry);
    setFocused(entry.key);
    setSearching(false);
    setQuery('');
  }
  React.useEffect(() => {
    if (pending.current === null || searching) return;
    list.current?.scrollToIndex({ index: pending.current, animated: false, viewPosition: 0.3 });
    pending.current = null;
  }, [searching]);
  const palette = senderPalettes[theme.dark ? 'dark' : 'light'];
  const actions = <>
    {searching ? null : <>
      {renderScreen ? null : <IconButton style={styles.touchTarget} icon={shared ? 'message-text-outline' : 'image-multiple-outline'}
        accessibilityLabel={t(shared ? 'library.view' : 'library.sharedMedia')} onPress={() => setShared(!shared)} />}
      {identity.action}
    </>}
    <IconButton style={styles.touchTarget} icon={searching ? 'close' : 'magnify'} accessibilityLabel={t(searching ? 'common.close' : 'viewer.transcriptSearch')}
      onPress={() => { setShared(false); setSearching((value) => !value); setQuery(''); }} />
  </>;
  const reader = <View style={styles.reader}>
    {identity.sheet}
    {renderScreen ? null : <View style={styles.toolbar}><View style={styles.flex} />{actions}</View>}
    {searching ? <View style={styles.toolbar}><TextInput value={query} maxLength={200} onChangeText={setQuery} autoFocus
      placeholder={t('viewer.transcriptSearch')} placeholderTextColor={theme.colors.onSurfaceVariant}
      accessibilityLabel={t('viewer.transcriptSearch')} style={[styles.searchInput, { color: theme.colors.onSurface }]} /></View> : null}
    {searching && needle ? <FlatList data={hits} keyExtractor={(entry) => entry.key} keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<Text style={styles.matches}>{t('viewer.transcriptMatches', { count: hits.length })}</Text>}
      ListEmptyComponent={<Text style={styles.centerText}>{t('viewer.transcriptNoMatches')}</Text>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" style={styles.hit} onPress={() => jump(item)}>
        {item.kind === 'day' ? null : <Text numberOfLines={3}>{item.kind === 'message' ? `${item.sender} · ` : ''}{item.body}</Text>}
      </Pressable>} /> : <FlatList ref={list} data={sharedEntries} keyExtractor={(entry) => entry.key}
      style={styles.flex} contentContainerStyle={styles.content} initialNumToRender={20} windowSize={7}
      ListEmptyComponent={<Text style={styles.centerText}>{t('viewer.transcriptEmpty')}</Text>}
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        list.current?.scrollToOffset({ offset: Math.max(0, averageItemLength * index), animated: false });
      }}
      renderItem={({ item }) => {
        if (item.kind === 'day') return <View style={styles.center}><Text variant="labelMedium" style={styles.dayPill}>{item.date}</Text></View>;
        if (item.kind === 'system') return <View style={styles.center}><Text style={styles.system}>{item.body}</Text></View>;
        if (item.kind === 'text') return <Text selectable style={styles.plain}>{item.body}</Text>;
        const message = byKey.get(item.key);
        const attachments = message?.attachments ?? [];
        const media = attachments.length ? attachments.map((attachment) => <ArchiveAttachment key={attachment.key}
          attachment={attachment} filename={item.attachment} resolve={resolve} latestOpen={latestOpen}
          onOpen={(output) => onOpenMedia(output, item.sender, [message?.date, item.time].filter(Boolean).join(' · '))} />)
          : item.attachment ? <Text variant="bodySmall">{t('library.mediaUnavailable', { filename: item.attachment })}</Text> : undefined;
        return <View accessibilityState={{ selected: focused === item.key }}
          style={focused === item.key ? { backgroundColor: theme.colors.secondaryContainer } : undefined}>
          <MessageBubble entry={item} mine={item.sender === identity.me} showName={item.startsRun}
            nameColor={palette[senderColorIndex(item.sender, palette.length)]} media={media} />
        </View>;
      }} />}
  </View>;
  return renderScreen ? renderScreen(actions, reader, shared, () => { setSearching(false); setQuery(''); setShared(!shared); }) : reader;
}

function ArchiveAttachment({ attachment, filename, resolve, onOpen, latestOpen }: {
  attachment: ArchivedConversation['messages'][number]['attachments'][number];
  filename?: string;
  resolve: ReturnType<typeof archiveMediaResolver>;
  onOpen: (output: ArchivedOutput) => void;
  latestOpen: React.RefObject<symbol | undefined>;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const [media, setMedia] = React.useState<MediaResolution>();
  const [thumbnail, setThumbnail] = React.useState<string>();
  const request = React.useRef<symbol | undefined>(undefined);
  React.useEffect(() => {
    const generation = Symbol();
    request.current = generation;
    setThumbnail(undefined);
    setMedia(undefined);
    void resolve(attachment).then(async (result) => {
      if (generation !== request.current) return;
      setMedia(result);
      const output = result.output;
      if (output && ['photo', 'video', 'gif', 'sticker'].includes(output.mediaType ?? '')) {
        const preview = await getThumbnail(output.uri);
        if (generation === request.current && preview.available) setThumbnail(preview.uri);
      }
    });
    return () => { request.current = undefined; };
  }, [attachment, resolve]);
  const output = media?.output;
  if (!media) return <ActivityIndicator />;
  if (!output) return <Text variant="bodySmall">{filename} · {t(`library.mediaState.${media.status}`)}</Text>;
  return <Pressable accessibilityRole="button" accessibilityLabel={t('library.openMedia', { filename: output.filename })}
    style={[styles.attachment, { backgroundColor: surfaceRoles(theme).low, flexWrap: 'wrap', minHeight: 48 }]} onPress={() => {
      const generation = Symbol();
      latestOpen.current = generation;
      request.current = generation;
      void resolve(attachment).then((result) => {
        if (request.current !== generation) return;
        setMedia(result);
        if (result.output && latestOpen.current === generation) onOpen(result.output);
      });
    }}>
    {thumbnail ? <Image source={thumbnail} style={{ width: 126, height: 94, borderRadius: radius.thumbnail }} contentFit="cover" />
      : <MaterialCommunityIcons name={output.mediaType === 'voice' || output.mediaType === 'audio' ? 'play-circle-outline' : 'paperclip'}
        size={22} color={theme.colors.onSurfaceVariant} />}
    <Text variant="bodySmall" numberOfLines={2} style={styles.attachmentName}>{output.filename}{media.status === 'temporary' ? ' · ' + t('library.temporary') : ''}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  hit: { padding: 12, minHeight: 48 },
  reader: { flex: 1, width: '100%' }, flex: { flex: 1, minWidth: 0 },
  participant: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: spacing.smallGap },
  toolbar: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingStart: spacing.smallGap },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: radius.button, paddingStart: 14, marginEnd: spacing.smallGap, minHeight: 48 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 8, paddingHorizontal: 8, textAlign: 'auto', writingDirection: 'auto' },
  matches: { textAlign: 'center', paddingBottom: spacing.tinyGap },
  content: { paddingHorizontal: spacing.gap, paddingVertical: spacing.smallGap, gap: 2 },
  center: { alignItems: 'center', paddingVertical: 6 },
  dayPill: { borderRadius: radius.chip, paddingHorizontal: 12, paddingVertical: 4 },
  system: { textAlign: 'center', borderRadius: radius.chip, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '90%', overflow: 'hidden' },
  plain: { fontSize: 15, lineHeight: 22, paddingVertical: 6, textAlign: 'auto', writingDirection: 'auto' },
  bubbleRow: { flexDirection: 'row', justifyContent: 'flex-start' },
  mineRow: { justifyContent: 'flex-end' },
  runStart: { marginTop: 6 },
  bubble: { maxWidth: '86%', minWidth: 72, borderRadius: radius.bubble, paddingHorizontal: 12, paddingTop: 7, paddingBottom: 5, gap: 2 },
  sender: { fontWeight: '700', textAlign: 'auto', writingDirection: 'auto' },
  body: { fontSize: 16, lineHeight: 22, textAlign: 'auto', writingDirection: 'auto' },
  omitted: { fontStyle: 'italic', opacity: 0.75 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  attachmentName: { flexShrink: 1, textAlign: 'auto', writingDirection: 'auto' },
  time: { alignSelf: 'flex-end', fontVariant: ['tabular-nums'], opacity: 0.85 },
  status: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, gap: 12 },
  centerText: { textAlign: 'center' },
  footer: { paddingHorizontal: spacing.smallGap, paddingTop: spacing.smallGap, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
  controls: { flexDirection: 'row', gap: 8 }, button: { flex: 1, borderRadius: radius.button }, buttonContent: { minHeight: 48 },
  touchTarget: { width: 48, height: 48, margin: 0 },
});
