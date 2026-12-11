const dayKeyFormatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(timeZone: string): Intl.DateTimeFormat | null {
  if (dayKeyFormatters.has(timeZone)) return dayKeyFormatters.get(timeZone) ?? null;
  let formatter: Intl.DateTimeFormat | null = null;
  try {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    formatter = null;
  }
  dayKeyFormatters.set(timeZone, formatter);
  return formatter;
}

export function dayKeyAt(millis: number | undefined, timeZone: string): string | null {
  if (millis === undefined || !Number.isFinite(millis) || !Number.isFinite(new Date(millis).getTime())) return null;
  const formatter = formatterFor(timeZone);
  if (!formatter) return null;
  const parts = formatter.formatToParts(millis);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function isValidDayKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return dayKeyAt(Date.parse(`${value}T12:00:00Z`), 'UTC') === value;
}

export function todayDayKey(now: Date = new Date(), timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone): string | null {
  return dayKeyAt(now.getTime(), timeZone);
}

export function addDaysToDayKey(day: string, delta: number): string | null {
  if (!isValidDayKey(day) || !Number.isSafeInteger(delta)) return null;
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

export function formatDayKey(day: string, language: string): string {
  if (!isValidDayKey(day)) return day;
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
  } catch {
    return day;
  }
}
