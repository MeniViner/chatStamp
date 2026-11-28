import { describe, expect, it } from 'vitest';
import { formatSourceDate, canonicalSourceTimeZone } from '../src/lib/dateEvidence';
import { isMessageDateVerified } from '../src/screens/resultsLogic';
import type { SaveFileResult } from '../src/types/media';

describe('source date evidence', () => {
  it('accepts a valid source time zone and rejects invalid input', () => {
    expect(canonicalSourceTimeZone('Asia/Jerusalem')).toBe('Asia/Jerusalem');
    expect(canonicalSourceTimeZone('not-an-iana-zone')).toBeUndefined();
    expect(canonicalSourceTimeZone('')).toBeUndefined();
  });
  it('shows only the available precision, in the source time zone', () => {
    const instant = '2025-01-15T10:00:00Z';
    const day = formatSourceDate(instant, 'day', 'en-GB', 'Asia/Jerusalem');
    const minute = formatSourceDate(instant, 'minute', 'en-GB', 'Asia/Jerusalem');
    expect(day).toContain('15');
    expect(day).not.toContain(':');
    expect(minute).toContain('12:00');
    expect(minute).not.toContain('12:00:00');
  });
  it('does not certify a source date when the source time zone was assumed', () => {
    const result: SaveFileResult = { filename: 'photo.jpg', ok: true, dateCorrectionVerified: true,
      galleryMaySortByImportTime: false, dateVerification: 'verified', timeZoneAssumed: true, timestampSource: 'chat' };
    expect(isMessageDateVerified(result)).toBe(false);
  });
});
