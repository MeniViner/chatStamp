import type { DatePrecision, SaveFileResult } from '../types/media';

export function canonicalSourceTimeZone(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim() || value.length > 100) return undefined;
  try {
    // Numeric offsets are not named zones and cannot represent daylight-saving rules.
    if (/^[+-]/.test(value.trim())) return undefined;
    return new Intl.DateTimeFormat('en', { timeZone: value.trim() }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export function formatSourceDate(
  value: string | number | null | undefined, precision: DatePrecision | null | undefined,
  language: string, timeZone?: string | null
): string {
  if (value == null || value === '') return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' };
  if (precision !== 'day') options.timeStyle = precision === 'second' ? 'medium' : 'short';
  if (timeZone) options.timeZone = timeZone;
  try {
    return new Intl.DateTimeFormat(language, options).format(date);
  } catch {
    return '';
  }
}

type MessageEvidence = Omit<SaveFileResult, 'dateCorrectionVerified' | 'galleryMaySortByImportTime'>;

export function hasVerifiedSourceDate(result: MessageEvidence): boolean {
  // Legacy verification certifies only the chosen storage target: its message link and source zone are unknown.
  if (!result.ok || (result.outcome !== undefined && result.outcome !== 'saved')
    || result.failureReason === 'already-saved' || result.dateVerification !== 'verified'
    || result.sourceDateKind !== 'chat' || result.sourceIsTranscript || result.dateAmbiguous
    || !result.timeZone || result.timeZoneAssumed !== false
    || !Number.isSafeInteger(result.messageIndex) || (result.messageIndex ?? -1) < 0
    || (result.datePrecision !== 'minute' && result.datePrecision !== 'second')
    || (result.timestampSource !== 'capture' && result.timestampSource !== 'chat')
    || result.verificationReason === 'date-unavailable') return false;
  const source = Date.parse(result.whatsAppDateIso ?? '');
  const unit = result.datePrecision === 'minute' ? 60_000 : 1000;
  const matches = (value?: number | null) => typeof value === 'number' && Number.isFinite(value)
    && Math.floor(value / unit) === Math.floor(source / unit);
  // Android's storage readback tolerates small conversion differences. A neighbouring minute/day
  // cannot verify the original message even if it falls inside that tolerance.
  return Number.isFinite(source) && matches(result.targetTimestampMillis) && matches(result.mediaStoreDateTaken)
    && (result.embeddedTimestampMillis == null || matches(result.embeddedTimestampMillis));
}

export function isMessageDateVerified(result: SaveFileResult): boolean {
  return result.dateCorrectionVerified && hasVerifiedSourceDate(result);
}
