import type { TranscriptEntry } from './transcriptMessages';
import type { CompletionSummary, MediaType } from '../types/media';

type Message = Exclude<TranscriptEntry, { kind: 'day' }>;
type ImportAttachment = { id: string; digest: string };
export type ArchiveInputMessage = {
  entry: Message;
  clock?: number;
  date?: string;
  attachments?: ImportAttachment[];
};
export type ConversationImport = {
  name: string;
  importedAt: string;
  transcriptDigest?: string;
  sourceArchiveDigest?: string;
  transcriptId?: string;
  messages: ArchiveInputMessage[];
  extraFiles: ImportAttachment[];
};
type ArchivedAttachment = { key: string; digest: string };
export type ArchivedMessage = Omit<ArchiveInputMessage, 'attachments'> & { attachments: ArchivedAttachment[] };
export type ArchivedOutput = { uri: string; deleted?: boolean; filename: string; mediaType?: MediaType };
export type ArchivedConversation = {
  version: 1;
  id: string;
  name: string;
  updatedAt: string;
  transcriptDigests: string[];
  messages: ArchivedMessage[];
  nextMessage: number;
  saved: Record<string, ArchivedOutput>;
  lastExportedMessageDate?: string;
  legacyIds?: string[];
  self?: string;
};

type AnchorMessage = ArchiveInputMessage | ArchivedMessage;

export function conversationAnchors(messages: readonly AnchorMessage[]): Set<string> {
  const anchors = new Set<string>();
  for (const { entry, clock, attachments } of messages) {
    if (entry.kind !== 'message' || entry.omitted || clock === undefined) continue;
    if (attachments?.length) {
      for (const { digest } of attachments) anchors.add(JSON.stringify(['media', clock, entry.sender, digest]));
    } else if (!entry.attachment && entry.body.trim().length >= 4) {
      anchors.add(JSON.stringify(['text', clock, entry.sender, entry.body]));
    }
  }
  return anchors;
}

export function conversationMatchScore(candidate: ArchivedConversation, input: ConversationImport,
  incoming = conversationAnchors(input.messages)): number {
  if (input.transcriptDigest && candidate.transcriptDigests.includes(input.transcriptDigest)) return 2;
  let shared = 0;
  for (const key of conversationAnchors(candidate.messages)) {
    if (incoming.has(key) && ++shared >= 2) return 1;
  }
  return 0;
}

export function findConversation(
  candidates: readonly ArchivedConversation[], input: ConversationImport
): ArchivedConversation | undefined {
  const anchors = conversationAnchors(input.messages);
  let selected: ArchivedConversation | undefined;
  let strongest = 0;
  for (const candidate of candidates) {
    const score = conversationMatchScore(candidate, input, anchors);
    if (score === 0) continue;
    if (score > strongest) {
      strongest = score;
      selected = candidate;
    } else if (score === strongest) selected = undefined;
  }
  return selected;
}

function groupingKey({ entry, clock, date }: ArchiveInputMessage | ArchivedMessage): string {
  const time = clock ?? (entry.kind === 'text' ? null : [date, entry.time]);
  if (entry.kind !== 'message') return JSON.stringify([time, entry.kind, entry.body]);
  return JSON.stringify([time, entry.kind, entry.sender, entry.attachment ? ['attachment', entry.caption] : entry.body]);
}

export function mergeConversation(previous: ArchivedConversation | undefined, input: ConversationImport, id: string) {
  const existing = previous?.messages ?? [];
  const groups = new Map<string, number[]>();
  const entries: Record<string, string> = Object.create(null) as Record<string, string>;
  const messages = [...existing];
  const used = new Set<number>();
  const incomingCounts = new Map<string, number>();
  const fullMatch = Boolean(input.transcriptDigest && previous?.transcriptDigests.includes(input.transcriptDigest));
  for (const incoming of input.messages) {
    const key = groupingKey(incoming);
    incomingCounts.set(key, (incomingCounts.get(key) ?? 0) + 1);
  }
  const bindings = new Map<ArchiveInputMessage, number>();
  let nextMessage = previous?.nextMessage ?? 0;
  existing.forEach((message, index) => {
    const key = groupingKey(message);
    const list = groups.get(key) ?? [];
    list.push(index);
    groups.set(key, list);
  });
  function sameSource(digest: string, attachment: ImportAttachment) {
    return digest === attachment.digest || (input.sourceArchiveDigest !== undefined &&
      digest === 'receipt:' + JSON.stringify([input.sourceArchiveDigest, attachment.id]));
  }
  function compatible(old: ArchivedMessage, incoming: ArchiveInputMessage) {
    if (old.entry.kind !== 'message' || incoming.entry.kind !== 'message' || !incoming.entry.attachment) return true;
    const before = old.attachments.map((attachment) => attachment.digest);
    const after = (incoming.attachments ?? []).map((attachment) => attachment.digest);
    if (before.length && after.length) {
      if (before.length === 1 && incoming.attachments?.length === 1 && sameSource(before[0], incoming.attachments[0])) return true;
      const ordered = [...after].sort();
      return before.length === after.length && [...before].sort().every((digest, index) => digest === ordered[index]);
    }
    return old.entry.body === incoming.entry.body;
  }
  // Bind verifiable occurrences before attachment placeholders consume their slots.
  const bind = (incoming: ArchiveInputMessage, verified: boolean) => {
    const pool = groups.get(groupingKey(incoming)) ?? [];
    const index = pool.find((candidate) => !used.has(candidate) && compatible(messages[candidate], incoming)
      && (!verified || messages[candidate].attachments.length > 0));
    if (index !== undefined) {
      used.add(index);
      bindings.set(incoming, index);
    }
  };
  for (const incoming of input.messages) if (incoming.attachments?.length) bind(incoming, true);
  for (const incoming of input.messages) {
    if (!bindings.has(incoming)) bind(incoming, false);
    const index = bindings.get(incoming);
    const group = groupingKey(incoming);
    const pool = groups.get(group) ?? [];
    const ambiguous = !fullMatch && pool.length > (incomingCounts.get(group) ?? 0)
      && pool.filter((candidate) => compatible(existing[candidate], incoming)).length > 1;
    const old = index === undefined ? undefined : messages[index];
    const key = old?.entry.key ?? `m-${++nextMessage}`;
    const attachments = [...old?.attachments ?? []];
    const claimed = new Set<string>();
    for (const attachment of incoming.attachments ?? []) {
      const previousAttachment = attachments.find((item) => sameSource(item.digest, attachment) && !claimed.has(item.key));
      const retained = previousAttachment ?? { key: `${key}:a:${attachments.length}`, digest: attachment.digest };
      if (!previousAttachment) attachments.push(retained);
      else if (previousAttachment.digest !== attachment.digest) {
        attachments[attachments.indexOf(previousAttachment)] = { ...previousAttachment, digest: attachment.digest };
      }
      claimed.add(retained.key);
      if (!ambiguous) entries[attachment.id] = retained.key;
    }
    if (index === undefined) messages.push({ ...incoming, entry: { ...incoming.entry, key }, attachments });
    else {
      used.add(index);
      messages[index] = { ...messages[index], attachments };
    }
  }
  const before = new Map<string, ArchivedMessage[]>();
  let following: ArchivedMessage | undefined;
  let offset = messages.length - 1;
  const moved = new Set<string>();
  for (let index = input.messages.length - 1; index >= 0; index--) {
    const incoming = input.messages[index];
    const binding = bindings.get(incoming);
    if (binding !== undefined) {
      following = messages[binding];
      continue;
    }
    const message = messages[offset--];
    if (following && message.clock !== undefined && message.clock === following.clock) {
      const bucket = before.get(following.entry.key) ?? [];
      bucket.push(message);
      before.set(following.entry.key, bucket);
      moved.add(message.entry.key);
    }
  }
  const orderedMessages = messages.flatMap((message) => moved.has(message.entry.key) ? []
    : [...(before.get(message.entry.key) ?? []).reverse(), message]);
  orderedMessages.sort((a, b) => (a.clock ?? -Infinity) - (b.clock ?? -Infinity));
  const occurrences = new Map<string, number>();
  for (const file of input.extraFiles) {
    const occurrence = occurrences.get(file.digest) ?? 0;
    occurrences.set(file.digest, occurrence + 1);
    if (input.sourceArchiveDigest) entries[file.id] = `file:${input.sourceArchiveDigest}:${file.digest}:${occurrence}`;
  }
  if (input.transcriptId && input.transcriptDigest) entries[input.transcriptId] = `transcript:${input.transcriptDigest}`;
  const conversation: ArchivedConversation = {
    version: 1, id: previous?.id ?? id, name: previous?.name ?? input.name, updatedAt: input.importedAt,
    transcriptDigests: [...new Set([...(previous?.transcriptDigests ?? []), ...(input.transcriptDigest ? [input.transcriptDigest] : [])])],
    messages: orderedMessages, nextMessage, saved: previous?.saved ?? {}, lastExportedMessageDate: previous?.lastExportedMessageDate,
    legacyIds: previous?.legacyIds, self: previous?.self
  };
  return { conversation, entries };
}

export function recordExport(conversation: ArchivedConversation, entries: Record<string, string>,
  completion: Pick<CompletionSummary, 'results' | 'failed' | 'cancelled'>): ArchivedConversation {
  const saved = { ...conversation.saved };
  const byOutput = new Map<number | string, number | undefined>();
  let latestClock: number | undefined;
  for (const message of conversation.messages) {
    for (const { key } of message.attachments) byOutput.set(key, message.clock);
    if (message.clock !== undefined && (latestClock === undefined || message.clock > latestClock)) latestClock = message.clock;
  }
  let lastExportedMessageDate = conversation.lastExportedMessageDate;
  for (const result of completion.results ?? []) {
    const key = result.entryId && entries[result.entryId];
    const uri = result.insertedUri;
    if (!key || !result.ok || result.outputDeleted || !uri?.startsWith('content://')
      || (result.outcome !== 'saved' && result.outcome !== 'skipped')) continue;
    saved[key] = { uri, filename: result.displayName ?? result.filename, mediaType: result.mediaType };
    const clock = key.startsWith('transcript:') ? latestClock : byOutput.get(key);
    if (!completion.failed && !completion.cancelled && clock !== undefined) {
      const date = new Date(clock).toISOString();
      if (!lastExportedMessageDate || date > lastExportedMessageDate) lastExportedMessageDate = date;
    }
  }
  return { ...conversation, saved, lastExportedMessageDate };
}

export function resolveSelf(senders: readonly string[], confirmed?: string, global?: string): string | undefined {
  for (const name of [confirmed, global]) {
    if (!name) continue;
    const matching = senders.filter((sender) => sender.normalize('NFC') === name.normalize('NFC'));
    if (matching.length === 1) return matching[0];
    if (matching.length > 1) return undefined;
  }
  return undefined;
}
