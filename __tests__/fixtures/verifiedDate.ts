export function verifiedMessageEvidence(iso = '2019-02-26T10:00:00.000Z') {
  const millis = Date.parse(iso);
  return {
    sourceDateKind: 'chat' as const, timestampSource: 'chat' as const,
    whatsAppDateIso: iso, sourceDateIso: iso, sourceTranscriptPath: '_chat.txt',
    datePrecision: 'minute' as const, timeZone: 'Asia/Jerusalem', timeZoneAssumed: false,
    messageIndex: 0, targetTimestampMillis: millis, mediaStoreDateTaken: millis,
    embeddedTimestampMillis: millis, dateVerification: 'verified' as const
  };
}
