import { attachedFileName, indexColonFilenames, parseWhatsAppLineHeader, splitMessageHeader } from './chatParser';
import { normalizeArchivePath, normalizeFilename } from './filename';
import { normalizeChatText } from './whatsappDate';

export type TranscriptOption = {
  index: number;
  sourcePath: string;
  sampledMessages: number;
  sampledMatchingReferences: number;
};

export type TranscriptChoice = { index: number; archiveFingerprint: string };

/** Present evidence from the bounded samples. A filename cannot break a tie between conversations. */
export function listTranscriptOptions(
  candidates: readonly { sourcePath: string; sample: string }[],
  media: readonly { filename: string; sourcePath: string }[]
): TranscriptOption[] {
  const paths = new Set(media.map((entry) => normalizeArchivePath(entry.sourcePath)));
  const names = new Set(media.map((entry) => normalizeFilename(entry.filename)));
  const options: TranscriptOption[] = [];
  const colonFiles = indexColonFilenames(media);
  candidates.forEach((candidate, index) => {
    let sampledMessages = 0, sampledMatchingReferences = 0;
    let insideMessage = false;
    for (const line of candidate.sample.split(/\r\n?|\n/)) {
      const header = parseWhatsAppLineHeader(line);
      const message = header && splitMessageHeader(header.body, line, colonFiles);
      if (header) {
        if (message) sampledMessages++;
        insideMessage = Boolean(message && !message.ambiguousHeader);
      }
      if (!insideMessage) continue;
      const name = attachedFileName(message?.body ?? normalizeChatText(line).trim());
      if (!name) continue;
      const path = normalizeArchivePath(name);
      if (path.includes('/') ? paths.has(path) : names.has(path)) sampledMatchingReferences++;
    }
    if (sampledMessages > 0) options.push({ index, sourcePath: candidate.sourcePath, sampledMessages, sampledMatchingReferences });
  });
  return options;
}
