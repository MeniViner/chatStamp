import { File } from 'expo-file-system';
import { parseWhatsAppLineHeader } from '../lib/chatParser';

const pageBytes = 32 * 1024;
const utf8Lookahead = 3;

export type TranscriptPage = Readonly<{
  text: string;
  offset: number;
  nextOffset: number | null;
  totalBytes: number;
  continued?: boolean;
}>;

/** Read only one bounded page from the already extracted local transcript. */
export async function readTranscriptPage(uri: string, offset = 0): Promise<TranscriptPage> {
  if (!uri.startsWith('file://') || !Number.isSafeInteger(offset) || offset < 0) {
    throw new RangeError('Invalid transcript location or offset.');
  }
  const file = new File(uri);
  if (!file.exists) throw new Error('Transcript is unavailable.');
  const handle = file.open();
  try {
    const totalBytes = handle.size;
    if (totalBytes === null || !Number.isSafeInteger(totalBytes) || totalBytes < 0 || offset > totalBytes) {
      throw new RangeError('Invalid transcript size or offset.');
    }
    handle.offset = offset;
    const wanted = Math.min(pageBytes + utf8Lookahead, totalBytes - offset);
    const bytes = new Uint8Array(wanted);
    let filled = 0;
    while (filled < wanted) {
      const part = handle.readBytes(wanted - filled);
      if (part.length === 0 || part.length > wanted - filled) throw new Error('Transcript changed during reading.');
      bytes.set(part, filled);
      filled += part.length;
    }
    // Include the remainder of the current UTF-8 code point, never half a Hebrew
    // letter or emoji. The next page starts at the first unconsumed byte.
    let end = Math.min(pageBytes, bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end++;
    if (bytes[end - 1] === 13 && bytes[end] === 10) end++;
    // Leave the last message for the next section when it would otherwise be split.
    // Search byte offsets so Hebrew, emoji, CRLF and interior BOMs are returned unchanged.
    const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    if (offset + end < totalBytes) {
      let lineEnd = end;
      let boundary = end;
      for (let pos = end - 1; pos >= 0; pos--) {
        if (bytes[pos] !== 10 && bytes[pos] !== 13) continue;
        const start = pos + 1;
        if (start < lineEnd) {
          const line = decoder.decode(bytes.subarray(start, lineEnd));
          // The page can end inside the date itself, before a complete header can be parsed.
          const partialHeader = lineEnd === end && line.length <= 80 && /^[\s\u200e\u200f]*\[?(?:\d|$)/.test(line);
          if (partialHeader) boundary = start;
          if (parseWhatsAppLineHeader(line)) {
            boundary = start;
            break;
          }
        }
        lineEnd = pos;
      }
      end = boundary;
    }
    const next = offset + end;
    const text = new TextDecoder('utf-8', { ignoreBOM: offset > 0 }).decode(bytes.subarray(0, end));
    const firstLine = text.split(/[\r\n]/, 1)[0];
    const continued = offset > 0 && text.length > 0 && !parseWhatsAppLineHeader(firstLine);
    return { text, offset, nextOffset: next < totalBytes ? next : null, totalBytes, ...(continued && { continued: true }) };
  } finally {
    handle.close();
  }
}

type SectionHit = { section: number; excerpt: string };
export type TranscriptSearch = { offsets: number[]; hits: SectionHit[] };

/** One excerpt per matching section. Keep only the portion needed to match across a page break. */
export async function searchTranscriptSections(uri: string, query: string, cancelled: () => boolean): Promise<TranscriptSearch> {
  const result: TranscriptSearch = { offsets: [], hits: [] };
  const needle = query.trim();
  if (!needle) return result;
  const literal = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
  const overlap = Math.max(0, needle.length - 1);
  let offset: number | null = 0;
  let tail = '';
  function add(section: number, text: string, index: number, length: number) {
    if (result.hits.at(-1)?.section === section) return;
    result.hits.push({ section, excerpt: text.slice(Math.max(0, index - 52), index + length + 68).trim() });
  }
  while (offset !== null && !cancelled()) {
    const page = await readTranscriptPage(uri, offset);
    const section = result.offsets.push(offset);
    if (tail) {
      const boundary = tail + page.text.slice(0, overlap);
      const match = literal.exec(boundary);
      if (match && match.index < tail.length && match.index + match[0].length > tail.length) {
        add(section - 1, boundary, match.index, match[0].length);
      }
    }
    const match = literal.exec(page.text);
    if (match) add(section, page.text, match.index, match[0].length);
    tail = overlap ? page.text.slice(-overlap) : '';
    offset = page.nextOffset;
    if (offset !== null) await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  return result;
}
