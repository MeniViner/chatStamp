import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { findConversation, mergeConversation, recordExport, resolveSelf } from '../src/lib/conversationArchive';
import type { ConversationImport } from '../src/lib/conversationArchive';
import type { SaveFileResult } from '../src/types/media';

type InputMessage = ConversationImport['messages'][number];

const day = '15/11/2026';
const minute = '10:30';
const epoch = Date.parse('2026-11-15T10:30:00.000Z');
const firstImport = '2026-11-15T12:00:00.000Z';
const laterImport = '2026-11-17T12:00:00.000Z';
const digest = (contents: string) => createHash('sha256').update(contents).digest('hex');

function message(key: string, body: string, sender = 'Dana', clock = epoch): InputMessage {
  return { date: day, clock, entry: { kind: 'message', key, time: minute, sender, body, omitted: false, startsRun: true } };
}

function attachment(key: string, name: string, contents?: string): InputMessage {
  const body = `${name} (file attached)\nתמונה מהטיול`;
  return {
    date: day,
    clock: epoch,
    entry: { kind: 'message', key, time: minute, sender: 'Dana', body, attachment: name,
      caption: 'תמונה מהטיול', omitted: false, startsRun: false },
    ...(contents === undefined ? {} : { attachments: [{ id: key, digest: digest(contents) }] })
  };
}

function input(name: string, messages: InputMessage[], changed = false): ConversationImport {
  return { name, importedAt: changed ? laterImport : firstImport, messages, extraFiles: [] };
}

function receipt(entryId: string, outcome: SaveFileResult['outcome'], extra: Partial<SaveFileResult> = {}): SaveFileResult {
  const ok = outcome === 'saved' || outcome === 'skipped';
  return { entryId, outcome, filename: 'photo.jpg', ok, dateCorrectionVerified: false,
    galleryMaySortByImportTime: false, insertedUri: ok ? 'content://media/external/downloads/17' : null, ...extra };
}

const anchors = [
  message('a1', 'The instructions for Friday are in the shared drive.', 'Noa', epoch - 60_000),
  message('a2', 'I put the small blue water bottle in the side pocket.'),
  message('a3', 'Please meet us under the clock at the visitor entrance.', 'Noa'),
  message('a4', 'The booking is for six people. The last place is reserved.'),
  message('a5', 'If Maya is late, I can wait outside with the tickets.', 'Noa'),
];

describe('persistent conversation identity', () => {
  it('recognizes a renamed, truncated, reordered export with substantial message overlap', () => {
    const old = mergeConversation(undefined,
      input('Trip', [message('older', 'This was in the first archive.', 'Noa', epoch - 90_000), ...anchors]), 'trip');
    const next = input('Different filename', [anchors[2], anchors[1], anchors[4], anchors[3], anchors[0],
      message('latest', 'Same-minute update from the later export.', 'Noa')], true);
    expect(findConversation([old.conversation], next)).toBe(old.conversation);
    const merged = mergeConversation(old.conversation, next, 'unused-new-id').conversation;
    expect(merged.messages).toHaveLength(7);
    expect(JSON.stringify(merged.messages)).toContain('This was in the first archive.');
    expect(JSON.stringify(merged.messages)).toContain('Same-minute update from the later export.');
    expect(mergeConversation(merged, next, 'unused-again').conversation.messages).toEqual(merged.messages);
  });

  it('keeps same-name chats apart when shared content is limited to generic messages', () => {
    const greetings = [message('a', 'OK'), message('b', 'Thanks', 'Noa')];
    const old = mergeConversation(undefined, input('Family', [...greetings, ...anchors]), 'one').conversation;
    const next = input('Family', [...greetings,
      message('b1', 'Grandma asked about the recipe for sesame biscuits.'),
      message('b2', 'She has the original notebook in the top drawer.', 'Noa')], true);
    expect(findConversation([old], next)).toBeUndefined();
  });

  it('leaves ambiguous overlap unresolved when two archives are equally strong candidates', () => {
    const oldA = mergeConversation(undefined, input('Trip', anchors), 'one').conversation;
    const oldB = mergeConversation(undefined, input('Trip', anchors), 'two').conversation;
    const next = input('Third name', [...anchors, message('a6', 'I sent the paperwork.')], true);
    expect(findConversation([oldA, oldB], next)).toBeUndefined();
  });

  it('prefers a single exact transcript match when another archive only shares overlap', () => {
    const exactTranscript = digest('full transcript');
    const first = { ...input('Trip', anchors), transcriptDigest: exactTranscript };
    const oldA = mergeConversation(undefined, first, 'one').conversation;
    const oldB = mergeConversation(undefined, input('Trip', [...anchors, message('b', 'A different ending.')]), 'two').conversation;
    const next = { ...first, name: 'Renamed trip', importedAt: laterImport };
    expect(findConversation([oldB, oldA], next)).toBe(oldA);
    expect(findConversation([oldA, oldB], next)).toBe(oldA);
  });

  it('retains all occurrences of repeated messages at the same timestamp through truncated re-imports', () => {
    const repeated = message('repeat-1', 'The same text was sent several times.');
    const all = [...anchors, repeated, { ...repeated, entry: { ...repeated.entry, key: 'repeat-2' } }];
    const original = mergeConversation(undefined, input('Trip', all), 'trip').conversation;
    const truncated = mergeConversation(original, input('Trip', [...anchors, repeated], true), 'trip').conversation;
    expect(truncated.messages).toHaveLength(7);
    const extended = mergeConversation(truncated, input('Trip', [...all, {
      ...repeated, entry: { ...repeated.entry, key: 'repeat-3' }
    }], true), 'trip').conversation;
    expect(extended.messages).toHaveLength(8);
    expect(mergeConversation(extended, input('Trip', all), 'trip').conversation.messages).toHaveLength(8);
  });
});

describe('cross-export attachment ledger', () => {
  it('uses attachment contents across renames and retains new same-minute content with the same filename', () => {
    const old = mergeConversation(undefined, input('Trip', [...anchors, attachment('old', 'photo.jpg', 'old JPEG')]), 'trip');
    const saved = recordExport(old.conversation, old.entries, { failed: 0, cancelled: 0, results: [receipt('old', 'saved')] });
    const next = mergeConversation(saved, input('Different archive name', [...anchors,
      attachment('renamed', 'IMG-clip.jpg', 'old JPEG'), attachment('new', 'photo.jpg', 'new JPEG')], true), 'trip');
    expect(next.entries.renamed).toBe(old.entries.old);
    expect(next.entries.new).not.toBe(old.entries.old);
    expect(next.conversation.saved[next.entries.renamed]).toBeDefined();
    expect(next.conversation.saved[next.entries.new]).toBeUndefined();
    expect(next.conversation.messages).toHaveLength(7);
  });

  it('tracks repeated identical attachments as distinct message occurrences independently of which was selected', () => {
    const old = mergeConversation(undefined, input('Trip', [...anchors,
      attachment('once', 'same.jpg', 'shared image'), attachment('twice', 'same.jpg', 'shared image')]), 'trip');
    const saved = recordExport(old.conversation, old.entries, { failed: 0, cancelled: 0, results: [receipt('once', 'saved')] });
    const next = mergeConversation(saved, input('Trip', [...anchors,
      attachment('new-first-entry', 'same.jpg', 'shared image'), attachment('new-second-entry', 'same.jpg', 'shared image'),
      attachment('third-entry', 'same.jpg', 'shared image')], true), 'trip');
    expect(new Set(Object.values(next.entries))).toHaveProperty('size', 3);
    expect(next.conversation.saved[next.entries['new-first-entry']]).toBeDefined();
    expect(next.conversation.saved[next.entries['new-second-entry']]).toBeUndefined();
    expect(next.conversation.saved[next.entries['third-entry']]).toBeUndefined();
  });

  it('does not suppress an indistinguishable truncated occurrence when only one old occurrence was saved', () => {
    const old = mergeConversation(undefined, input('Trip', [...anchors,
      attachment('once', 'same.jpg', 'shared image'), attachment('twice', 'same.jpg', 'shared image')]), 'trip');
    const saved = recordExport(old.conversation, old.entries, { failed: 0, cancelled: 0, results: [receipt('once', 'saved')] });
    const truncated = mergeConversation(saved, input('Trip', [...anchors,
      attachment('ambiguous', 'same.jpg', 'shared image')], true), 'trip');
    expect(truncated.entries.ambiguous).toBeUndefined();
    expect(truncated.conversation.messages).toHaveLength(7);
    expect(truncated.conversation.saved[old.entries.once]).toBeDefined();
    expect(truncated.conversation.saved[old.entries.twice]).toBeUndefined();
  });

  it('allows a previously missing attachment to become eligible when its actual file arrives', () => {
    const original = mergeConversation(undefined, input('Trip', [...anchors, attachment('missing', 'photo.jpg')]), 'trip');
    expect(original.entries.missing).toBeUndefined();
    const next = mergeConversation(original.conversation, input('Trip', [...anchors,
      attachment('found', 'photo.jpg', 'verified file bytes')], true), 'trip');
    expect(next.entries.found).toBeDefined();
    expect(next.conversation.saved[next.entries.found]).toBeUndefined();
    expect(next.conversation.messages).toHaveLength(6);
  });

  it('reserves a known occurrence for the later content-verified match instead of an earlier missing file', () => {
    const old = mergeConversation(undefined, input('Trip', [...anchors, attachment('exported', 'photo.jpg', 'known bytes')]), 'trip');
    const saved = recordExport(old.conversation, old.entries, { failed: 0, cancelled: 0, results: [receipt('exported', 'saved')] });
    const next = mergeConversation(saved, input('Trip', [...anchors,
      attachment('missing', 'photo.jpg'), attachment('present', 'photo.jpg', 'known bytes')], true), 'trip');
    expect(next.entries.missing).toBeUndefined();
    expect(next.entries.present).toBe(old.entries.exported);
    expect(next.conversation.saved[next.entries.present]).toBeDefined();
    expect(next.conversation.messages).toHaveLength(7);
  });

  it('commits positively confirmed items from a partial save and retains the previous successful checkpoint', () => {
    const old = mergeConversation(undefined, input('Trip', [...anchors, attachment('before', 'before.jpg', 'first save')]), 'trip');
    const saved = recordExport(old.conversation, old.entries, { failed: 0, cancelled: 0, results: [receipt('before', 'saved')] });
    expect(saved.lastExportedMessageDate).toBeDefined();

    const next = mergeConversation(saved, input('Trip', [...anchors,
      ...['ok', 'failed', 'cancelled', 'unselected', 'uri-missing'].map((entry, index) => {
        const fileMessage = attachment(entry, `${entry}.jpg`, `bytes ${entry}`);
        return { ...fileMessage, clock: epoch + 60_000 * (index + 1) };
      })], true), 'trip');
    const partial = recordExport(next.conversation, next.entries, { failed: 1, cancelled: 1, results: [
      receipt('ok', 'saved'), receipt('failed', 'failed'), receipt('cancelled', 'cancelled'),
      receipt('uri-missing', 'saved', { insertedUri: null }), receipt('unrelated-entry', 'saved')
    ] });
    expect(partial.lastExportedMessageDate).toBe(saved.lastExportedMessageDate);
    expect(partial.saved[next.entries.ok]).toBeDefined();
    for (const name of ['failed', 'cancelled', 'unselected', 'uri-missing']) {
      expect(partial.saved[next.entries[name]]).toBeUndefined();
    }
    expect(Object.keys(partial.saved)).toHaveLength(2);
  });

  it('records a clean checkpoint from the latest successfully exported message and keeps it on older retries', () => {
    const later = { ...attachment('newer', 'newer.jpg', 'second photo'), clock: epoch + 60_000 };
    const archive = mergeConversation(undefined, input('Trip', [...anchors, attachment('older', 'older.jpg', 'first photo'), later]), 'trip');
    const saved = recordExport(archive.conversation, archive.entries, { failed: 0, cancelled: 0,
      results: [receipt('newer', 'saved')] });
    expect(saved.lastExportedMessageDate).toBe(new Date(epoch + 60_000).toISOString());
    expect(saved.saved[archive.entries.older]).toBeUndefined();
    const retry = recordExport(saved, archive.entries, { failed: 0, cancelled: 0, results: [receipt('older', 'saved')] });
    expect(retry.lastExportedMessageDate).toBe(saved.lastExportedMessageDate);
    expect(retry.saved[archive.entries.older]).toBeDefined();
  });
});

describe('confirmed participant identity', () => {
  it('prefers the previously confirmed conversation participant to a global match', () => {
    expect(resolveSelf(['דנה', 'Dana', 'Noa'], 'דנה', 'Dana')).toBe('דנה');
  });

  it('restores a unique exact global match and recognizes canonical Unicode equivalence', () => {
    expect(resolveSelf(['José', 'Noa'], undefined, 'Jose\u0301')).toBe('José');
  });

  it('requires confirmation when spelling looks similar or equivalent Unicode names are ambiguous', () => {
    expect(resolveSelf(['Dana M.', 'Dan', 'Noa'], undefined, 'Dana')).toBeUndefined();
    expect(resolveSelf(['José', 'Jose\u0301', 'Noa'], undefined, 'José')).toBeUndefined();
  });
});
