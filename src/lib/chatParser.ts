import type { ChatMediaRecord, ChatPreview, ExtractedMediaFile } from '../types/media';
import { normalizeArchivePath, normalizeFilename } from './filename';
import {
  chooseDateOrder, createLocalDateResolver, DATE_PART_PATTERN, getWallTime, normalizeChatText,
  readLocalChatTime, TIME_PART_PATTERN, type DateOrder, type LocalChatTime
} from './whatsappDate';

type ArchiveEntry = Pick<ExtractedMediaFile, 'id' | 'filename' | 'sourcePath'>;
type ParseOptions = { timeZone?: string; previewLimit?: number; skippedPaths?: readonly string[] };

export type ChatParseResult = {
  records: ChatMediaRecord[];
  skippedLines: string[];
  senderCount: number;
  attachmentReferences: number;
  missingAttachmentReferences: number;
  undatableAttachmentReferences: number;
  ambiguousAttachmentReferences: number;
  excludedAttachmentReferences: number;
  omittedMediaMessages: number;
  latestPrecision?: LocalChatTime['precision'];
  latestAmbiguous?: boolean;
  dateOrder: DateOrder;
  timeZone: string;
  timeZoneAssumed: boolean;
  latestMessageDateIso: string | null;
  preview: ChatPreview;
};

type Header = { date: string; time: string; body: string };
type Group = { header: Header; local?: LocalChatTime; rawLines: string[]; continuation: string[] };

const headerDate = `(?<date>${DATE_PART_PATTERN}),?\\s*(?<time>${TIME_PART_PATTERN})`;
const headers = [
  new RegExp(`^${headerDate}\\s*-\\s*(?<body>.*)$`, 'i'),
  new RegExp(`^\\[${headerDate}\\]\\s*(?:-\\s*)?(?<body>.*)$`, 'i')
];
const iosAttachment = /^<attached:\s*([^>]+)>\s*$/i;
const androidAttachment = /\s+\((?:file attached|הקובץ מצורף|מצורף קובץ)\)\s*$/i;
const linesPerSlice = 512;

export function parseWhatsAppChatText(
  text: string, files: readonly ArchiveEntry[] = [], options: ParseOptions = {}
): ChatParseResult {
  const work = parseChat(text, files, options);
  let result = work.next();
  while (!result.done) result = work.next();
  return result.value;
}

export async function parseWhatsAppChatTextAsync(
  text: string, files: readonly ArchiveEntry[], options: ParseOptions = {}
): Promise<ChatParseResult> {
  const work = parseChat(text, files, options);
  let result = work.next();
  while (!result.done) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    result = work.next();
  }
  return result.value;
}

/** Date, time and remaining text of a WhatsApp message header line, after removing direction marks. */
export function parseWhatsAppLineHeader(line: string): Readonly<Header> | undefined {
  return parseHeader(normalizeChatText(line).trim());
}

/** The attached file name in a message body, in either the Android or the iOS export form. */
export function attachedFileName(body: string): string | undefined {
  const tagged = iosAttachment.exec(body)?.[1];
  if (tagged) return tagged.trim();
  const suffix = androidAttachment.exec(body);
  return suffix ? body.slice(0, suffix.index).trim() : undefined;
}

function parseHeader(line: string): Header | undefined {
  for (const pattern of headers) {
    const groups = pattern.exec(line)?.groups;
    if (groups) return { date: groups.date, time: groups.time, body: groups.body };
  }
  return undefined;
}

const omittedMedia = /^(?:<Media omitted>|<המדיה לא נכללה>|מדיה לא נכללה|(?:image|video|audio|sticker|GIF|document|Contact card) omitted)$/i;
export function isOmittedMedia(body: string): boolean {
  return omittedMedia.test(body.trim());
}

export function isDeletedMessage(body: string): boolean {
  return /^(?:This message was deleted|You deleted this message)\.?$/i.test(body.trim());
}

/** Usually Android has no colons in its filenames. Allocate a lookup only for archives that do. */
export function indexColonFilenames(files: readonly Pick<ArchiveEntry, 'filename' | 'sourcePath'>[]) {
  if (!files.some((file) => (file.sourcePath ?? file.filename).includes(': '))) return undefined;
  const names = new Set<string>();
  let longest = 0;
  for (const file of files) {
    for (const key of [file.filename, file.sourcePath ?? file.filename]) {
      names.add(normalizeArchivePath(key));
      longest = Math.max(longest, key.length);
    }
  }
  return { names, longest };
}

/** Split both views identically. Inside an iOS attachment tag colons belong to the tag. */
export function splitMessageHeader(text: string, rawLine: string, colonFiles?: ReturnType<typeof indexColonFilenames>):
  { sender: string; body: string; ambiguousHeader?: boolean } | undefined {
  const first = text.indexOf(':');
  if (first < 1) return undefined;
  let separator = first;
  let ambiguousHeader = false;
  const tag = text.search(/<attached:\s*/i);
  const androidSuffix = androidAttachment.exec(text);
  if (tag >= 0 && iosAttachment.test(text.slice(tag))) {
    const beforeTag = text.slice(0, tag).trimEnd();
    if (beforeTag.endsWith(':')) separator = beforeTag.length - 1;
  } else if (androidSuffix) {
    const filenameEnd = androidSuffix.index;
    const last = text.lastIndexOf(': ', filenameEnd);
    if (last >= first) separator = last;
    if (colonFiles && first < last) {
      let matched: number | undefined;
      for (let pos = last; pos >= first && filenameEnd - pos - 2 <= colonFiles.longest;
        pos = text.lastIndexOf(': ', pos - 1)) {
        if (!colonFiles.names.has(normalizeArchivePath(text.slice(pos + 1, filenameEnd)))) continue;
        if (matched !== undefined) { ambiguousHeader = true; break; }
        matched = pos;
      }
      separator = matched ?? separator;
    }
  }
  const body = text.slice(separator + 1).trim();
  const sender = text.slice(0, separator).trim();
  // Bracketed iOS group notices prefix the notice with LRM. Tagged and omitted media remain messages.
  const rawSeparator = rawLine.indexOf(': ');
  if (normalizeChatText(rawLine).trimStart().startsWith('[') && rawSeparator >= 0 &&
      rawLine[rawSeparator + 2] === '\u200e' && !attachedFileName(body) && !isOmittedMedia(body) && !isDeletedMessage(body)) {
    return undefined;
  }
  return sender ? { sender, body, ambiguousHeader } : undefined;
}

function indexArchive(files: readonly ArchiveEntry[]) {
  const paths = new Map<string, ArchiveEntry | null>();
  const names = new Map<string, ArchiveEntry | null>();
  for (const file of files) {
    const path = normalizeArchivePath(file.sourcePath ?? file.filename);
    const name = normalizeFilename(file.filename);
    paths.set(path, paths.has(path) ? null : file);
    names.set(name, names.has(name) ? null : file);
  }
  return (name: string) => {
    const path = normalizeArchivePath(name);
    return path.includes('/') ? paths.get(path) : names.get(path);
  };
}

function* parseChat(text: string, files: readonly ArchiveEntry[], options: ParseOptions): Generator<void, ChatParseResult> {
  const skippedLines: string[] = [];
  const groups: Group[] = [];
  const dateFields: LocalChatTime[] = [];
  let current: Group | undefined;
  const lines = text.split(/\r\n?|\n/);
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0 && index % linesPerSlice === 0) yield;
    const rawLine = lines[index];
    const line = normalizeChatText(rawLine).trim();
    if (!line) continue;
    const header = parseHeader(line);
    if (header) {
      const local = readLocalChatTime(header.date, header.time);
      current = { header, local, rawLines: [rawLine], continuation: [] };
      groups.push(current);
      if (local && splitMessageHeader(header.body, rawLine)) dateFields.push(local);
    } else if (current) {
      current.rawLines.push(rawLine);
      current.continuation.push(line);
    } else {
      skippedLines.push(rawLine);
    }
  }

  const { order, ambiguous } = chooseDateOrder(dateFields);
  const timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
  const resolveDate = createLocalDateResolver(timeZone);
  const findFile = indexArchive(files);
  const colonFiles = indexColonFilenames(files);
  const counts = new Map<string, number>();
  const senders = new Set<string>();
  const excluded = new Set((options.skippedPaths ?? []).flatMap((path) => [normalizeArchivePath(path), normalizeFilename(path)]));
  let attachmentReferences = 0, missingAttachmentReferences = 0, ambiguousAttachmentReferences = 0;
  let excludedAttachmentReferences = 0, omittedMediaMessages = 0;
  let latestPrecision: LocalChatTime['precision'] | undefined;
  let latestAmbiguous: boolean | undefined;
  const records: (ChatMediaRecord & { archiveEntryId: string })[] = [];
  const preview: ChatPreview = { messages: [], totalMessages: 0, truncated: false };
  let latestMessageDateIso: string | null = null;
  for (let index = 0; index < groups.length; index += 1) {
    if (index > 0 && index % linesPerSlice === 0) yield;
    const group = groups[index];
    const message = splitMessageHeader(group.header.body, group.rawLines[0], colonFiles);
    if (!message) continue; // A timestamped system notice has no sender.
    const body = [message.body, ...group.continuation].join('\n').trim();
    const filesInMessage = new Map<string, ArchiveEntry>();
    for (const line of [message.body, ...group.continuation]) {
      const name = attachedFileName(line);
      if (!name) continue;
      attachmentReferences++;
      const file = findFile(name);
      const alsoExcluded = excluded.has(normalizeArchivePath(name));
      if (message.ambiguousHeader || file === null || (file && alsoExcluded)) ambiguousAttachmentReferences++;
      else if (file === undefined) {
        if (alsoExcluded) excludedAttachmentReferences++;
        else missingAttachmentReferences++;
      } else {
        counts.set(file.id, (counts.get(file.id) ?? 0) + 1);
        filesInMessage.set(file.id, file);
      }
    }
    if (isOmittedMedia(message.body)) omittedMediaMessages++;
    const local = group.local;
    const wallTime = local ? getWallTime(local, order) : undefined;
    const date = wallTime === undefined ? undefined : resolveDate(wallTime);
    if (!date || !local) {
      skippedLines.push(group.rawLines.join('\n'));
      continue;
    }
    const dateAmbiguous = date.ambiguous || (ambiguous && !local.yearFirst && local.parts[0] !== local.parts[1]);
    if (latestMessageDateIso === null || date.iso > latestMessageDateIso) {
      latestMessageDateIso = date.iso;
      latestPrecision = local.precision;
      latestAmbiguous = dateAmbiguous;
    }
    if (!message.ambiguousHeader) senders.add(message.sender);
    preview.totalMessages += 1;
    if (!message.ambiguousHeader && preview.messages.length < (options.previewLimit ?? 160)) {
      preview.messages.push({
        id: `${date.iso}:${index}`,
        sender: message.sender,
        messageDateIso: date.iso,
        body
      });
    }

    if (filesInMessage.size === 0) continue;
    const rawLine = group.rawLines.join('\n');
    for (const file of filesInMessage.values()) records.push({
      id: `${date.iso}:${file.id}`,
      archiveEntryId: file.id,
      messageIndex: index,
      filename: file.filename,
      normalizedFilename: normalizeFilename(file.filename),
      sender: message.sender,
      messageDateIso: date.iso,
      datePrecision: local.precision,
      sourceClockText: group.header.date + ' ' + group.header.time,
      dateAmbiguous,
      rawLine
    });
  }
  preview.truncated = preview.messages.length < preview.totalMessages;
  if (preview.totalMessages === 0) preview.rawFallback = text.slice(0, 12_000);
  for (const count of counts.values()) if (count > 1) ambiguousAttachmentReferences += count;
  const unique = records.filter((record) => counts.get(record.archiveEntryId) === 1);
  const undatableAttachmentReferences = attachmentReferences - unique.length - missingAttachmentReferences
    - ambiguousAttachmentReferences - excludedAttachmentReferences;
  return { records: unique, undatableAttachmentReferences, skippedLines,
    senderCount: senders.size, attachmentReferences, missingAttachmentReferences, ambiguousAttachmentReferences,
    excludedAttachmentReferences, omittedMediaMessages, dateOrder: order, timeZone, timeZoneAssumed: !options.timeZone,
    latestMessageDateIso, latestAmbiguous, latestPrecision, preview };
}
