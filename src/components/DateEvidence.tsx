import React from 'react';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import type { SaveFileResult } from '../types/media';
import { formatSourceDate } from '../lib/dateEvidence';

export function DateEvidence({ result }: { result: SaveFileResult }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en';
  const source = result.sourceDateKind ?? (result.whatsAppDateIso ? 'chat' : result.timestampSource ?? 'unknown');
  const sourceLabel = result.sourceIsTranscript ? 'transcript' : source;
  const sourceDate = formatSourceDate(result.sourceDateIso ?? result.whatsAppDateIso, result.datePrecision, locale, result.timeZone);
  const rows = [t('evidence.source', { source: t(`evidence.sources.${sourceLabel}`) })];
  if (result.sourceTranscriptPath) rows.push(t('evidence.transcriptPath', { path: result.sourceTranscriptPath }));
  if (result.sourceClockText) rows.push(t('evidence.writtenClock', { date: result.sourceClockText }));
  if (sourceDate) rows.push(t('evidence.sourceDate', { date: sourceDate }));
  if (result.datePrecision) rows.push(t('evidence.precision', { precision: t(`evidence.units.${result.datePrecision}`) }));
  if (result.senderName && !result.sourceIsTranscript) rows.push(t('evidence.sender', { sender: result.senderName }));
  if (result.messageIndex != null) rows.push(t('evidence.entry', { number: result.messageIndex + 1 }));
  if (result.timeZone) rows.push(t(result.timeZoneAssumed === true ? 'evidence.assumedZone' :
    result.timeZoneAssumed === false ? 'evidence.confirmedZone' : 'evidence.recordedZone', { zone: result.timeZone }));
  if (result.timestampSource === 'capture') rows.push(t('evidence.usedCapture'));
  if (result.datePrecision === 'minute' && result.sourceDateIso && result.timestampSource === 'chat'
    && result.targetTimestampMillis != null && Date.parse(result.sourceDateIso) !== result.targetTimestampMillis) rows.push(t('evidence.ordering'));
  // UTC keeps the exact written and observed instants unambiguous, regardless of the display zone.
  const stamps = [
    ['evidence.target', result.targetTimestampMillis],
    ['evidence.embedded', result.embeddedTimestampMillis],
    ['evidence.indexed', result.mediaStoreDateTaken],
    ['evidence.modified', result.observedModifiedMillis]
  ] as const;
  for (const [key, value] of stamps) {
    const date = typeof value === 'number' ? new Date(value) : null;
    rows.push(t(key, { date: date && Number.isFinite(date.getTime()) ? date.toISOString() : t('evidence.unavailable') }));
  }
  return <Text selectable variant="bodySmall">{rows.join('\n')}</Text>;
}
