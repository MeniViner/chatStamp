import { describe, expect, it } from 'vitest';
import { classifyMedia, getMimeTypeForMedia, isContactFile } from '../src/lib/mediaClassifier';

describe('classifyMedia', () => {
  it.each([
    ['IMG-20260429-WA0030.jpg', 'photo'],
    ['IMG-20260429-WA0030.jpeg', 'photo'],
    ['VID-20260429-WA0039.mp4', 'video'],
    ['PTT-20251222-WA0089.opus', 'voice'],
    ['AUD-20251222-WA0001.opus', 'voice'],
    ['random.opus', 'voice'],
    ['STK-20260429-WA0001.webp', 'sticker'],
    ['anything.webp', 'sticker'],
    ['סמל2.pdf', 'document'],
    ['contact.vcf', 'document'],
    ['_chat.txt', 'document']
  ] as const)('%s => %s', (filename, expected) => {
    expect(classifyMedia(filename)).toBe(expected);
  });

  it('shares the chat transcript as text/plain', () => {
    expect(getMimeTypeForMedia('_chat.txt')).toBe('text/plain');
  });

  it.each(['contact.vcf', 'CONTACT.VCF', 'folder/Contact Card.vcf'])('recognizes %s as a contact file', (filename) => {
    expect(isContactFile(filename)).toBe(true);
  });

  it.each(['contact.vcf.txt', 'contact.pdf', 'vcf', '_chat.txt'])('does not treat %s as a contact file', (filename) => {
    expect(isContactFile(filename)).toBe(false);
  });
});
