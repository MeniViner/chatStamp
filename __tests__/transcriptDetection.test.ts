import { describe, expect, it } from 'vitest';
import { listTranscriptOptions } from '../src/lib/transcriptDetection';

const sample = '15/01/2025, 11:45 - Noa: memo.jpg (file attached)';

describe('transcript candidates', () => {
  it('shows both viable transcripts with sample evidence regardless of the canonical filename', () => {
    const candidates = [
      { sourcePath: 'notes.txt', sample: 'plain text' },
      { sourcePath: '_chat.txt', sample: '15/01/2025, 09:15 - Sender: text' },
      { sourcePath: "nested/צ׳אט WhatsApp.txt", sample },
    ];
    expect(listTranscriptOptions(candidates, [{filename: 'memo.jpg', sourcePath: 'photos/memo.jpg'}])).toEqual([
      { index: 1, sourcePath: '_chat.txt', sampledMessages: 1, sampledMatchingReferences: 0 },
      { index: 2, sourcePath: "nested/צ׳אט WhatsApp.txt", sampledMessages: 1, sampledMatchingReferences: 1 },
    ]);
  });
  it('counts references only inside sampled messages and rejects an ambiguous colon interpretation', () => {
    const text = ['memo.jpg (file attached)', '15/01/2025, 09:15 - Dana: caption',
      'memo.jpg (file attached)', '15/01/2025, 09:16 - Dana: Budget: memo.jpg (file attached)',
      '15/01/2025, 09:17 - System notice', 'memo.jpg (file attached)'].join('\n');
    const entries = ['memo.jpg', 'Budget: memo.jpg'].map((filename) => ({ filename, sourcePath: filename }));
    expect(listTranscriptOptions([{ sourcePath: 'chat.txt', sample: text }], entries)[0])
      .toMatchObject({ sampledMessages: 2, sampledMatchingReferences: 1 });
  });
  it('excludes ordinary text and keeps a single viable candidate regardless of its name', () => {
    expect(listTranscriptOptions([{ sourcePath: 'notes.txt', sample: 'plain text' }], [])).toEqual([]);
    expect(listTranscriptOptions([{ sourcePath: 'unknown.txt', sample }], [])).toHaveLength(1);
  });
});
