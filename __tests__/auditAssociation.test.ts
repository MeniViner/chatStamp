import { describe, expect, it } from 'vitest';
import { parseWhatsAppChatText } from '../src/lib/chatParser';
import { toTranscriptEntries } from '../src/lib/transcriptMessages';

const files = [{ filename: 'memo.jpg', id: 'one', sourcePath: 'memo.jpg' }];
const parse = (text: string) => parseWhatsAppChatText(text, files, { timeZone: 'Asia/Jerusalem' });

describe('audited message-to-file evidence', () => {
  const mention = '14/01/2025, 09:00 - Dana: memo.jpg';
  const attachment = '15/01/2025, 11:45 - Help: Desk: memo.jpg (file attached)';
  it('uses the marked attachment instead of a plain-text mention in either order', () => {
    for (const lines of [[mention, attachment], [attachment, mention]]) {
      expect(parse(lines.join('\n')).records).toMatchObject([{ sender: 'Help: Desk', messageDateIso: '2025-01-15T09:45:00.000Z' }]);
    }
  });
  it('does not attribute a lone filename mention or conflicting attachment messages', () => {
    expect(parse(mention).records).toHaveLength(0);
    const repeated = parse(attachment + '\n16/01/2025, 13:00 - Dana: memo.jpg (file attached)');
    expect(repeated.records).toHaveLength(0);
    expect(repeated.ambiguousAttachmentReferences).toBe(2);
  });
  it('separates missing and omitted references, ordinary messages, and parsing failures', () => {
    const result = parse([mention, attachment, '15/01/2025, 12:00 - Dana: missing.jpg (file attached)',
      '15/01/2025, 12:10 - Dana: <Media omitted>'].join('\n'));
    expect(result).toMatchObject({missingAttachmentReferences: 1, omittedMediaMessages: 1, skippedLines: [], senderCount: 2});
  });
  it('uses the same sender in the reader and importer for a marked attachment', () => {
    const entry = toTranscriptEntries(attachment).find((item) => item.kind === 'message');
    expect(entry).toMatchObject({sender: 'Help: Desk', attachment: 'memo.jpg'});
  });
});

it('withholds a marked link when colon placement can refer to two different archive entries', () => {
  const collision = [...files, { id: 'two', filename: 'Budget: memo.jpg', sourcePath: 'Budget: memo.jpg' }];
  const text = '15/01/2025, 10:00 - Dana: Budget: memo.jpg (file attached)';
  expect(parseWhatsAppChatText(text, collision, { timeZone: 'UTC' })).toMatchObject({
    records: [], ambiguousAttachmentReferences: 1
  });
  expect(parseWhatsAppChatText(text, collision.slice(1), { timeZone: 'UTC' }).records)
    .toMatchObject([{ filename: 'Budget: memo.jpg', sender: 'Dana' }]);
});

it('accounts for an explicit reference to a unique file in a missing daylight-saving hour', () => {
  const parsed = parseWhatsAppChatText('09/03/2025, 02:30 - Dana: memo.jpg (file attached)', files,
    { timeZone: 'America/New_York' });
  expect(parsed).toMatchObject({ attachmentReferences: 1, records: [], undatableAttachmentReferences: 1 });
});

it('cannot prove which entry a bare attachment names when a rejected path shares its basename', () => {
  const safe = [{ filename: 'memo.jpg', id: 'safe', sourcePath: 'photos/memo.jpg' }];
  const options = { timeZone: 'UTC', skippedPaths: ['../memo.jpg'] };
  const marked = '15/01/2025, 10:00 - Dana: memo.jpg (file attached)';
  expect(parseWhatsAppChatText(marked, safe, options)).toMatchObject({ records: [], ambiguousAttachmentReferences: 1 });
  expect(parseWhatsAppChatText(marked.replace('memo.jpg', 'photos/memo.jpg'), safe, options).records)
    .toMatchObject([{ archiveEntryId: 'safe' }]);
});
