export type MediaType = 'photo' | 'video' | 'voice' | 'audio' | 'sticker' | 'gif' | 'document' | 'unknown';
export type DateSource = 'chat' | 'filename' | 'zip-entry' | 'none';
export type DatePrecision = 'day' | 'minute' | 'second';

type ChatPreviewMessage = {
  id: string;
  sender: string;
  messageDateIso: string;
  body: string;
};

export type ChatPreview = {
  messages: ChatPreviewMessage[];
  totalMessages: number;
  truncated: boolean;
  rawFallback?: string;
};

export type PipelineStage =
  | 'welcome'
  | 'analyzing'
  | 'selectFiles'
  | 'saving'
  | 'results'
  | 'settings'
  | 'history'
  | 'error';

export type ChatMediaRecord = {
  id: string;
  filename: string;
  normalizedFilename: string;
  sender: string;
  messageDateIso: string;
  rawLine: string;
  sourceClockText?: string;
  archiveEntryId?: string;
  messageIndex?: number;
  datePrecision?: Exclude<DatePrecision, 'day'>;
  dateAmbiguous?: boolean;
};

export type ExtractedMediaFile = {
  id: string;
  filename: string;
  normalizedFilename: string;
  uri: string;
  mediaType: MediaType;
  sourceKind?: 'zip-media' | 'chat-transcript';
  contentDigest?: string;
  sourcePath?: string;
  modificationTime?: string;
  sizeBytes?: number;
  thumbnailUri?: string;
  matchedRecord?: ChatMediaRecord;
  dateSource?: DateSource;
  dateIso?: string;
  saveDateIso?: string;
  datePrecision?: DatePrecision;
  dateAmbiguous?: boolean;
  timeZone?: string;
  timeZoneAssumed?: boolean;
  transcriptPreview?: ChatPreview;
  sourceTranscriptPath?: string;
};

export type ImportSummary = {
  parsedMessages?: number;
  attachmentReferences?: number;
  missingAttachmentReferences?: number;
  ambiguousAttachmentReferences?: number;
  excludedAttachmentReferences?: number;
  undatableAttachmentReferences?: number;
  omittedMediaMessages?: number;
  filenameDates?: number;
  archiveDates?: number;
  undatedFiles?: number;
  chatRecords: number;
  skippedChatLines: number;
  extractedEntries: number;
  skippedZipEntries: number;
  skippedEntries?: { sourcePath: string; reason: 'unsafe-path' | 'unsupported-type' }[];
  matchedMedia: number;
  unmatchedMedia: number;
  senders: number;
  photos: number;
  videos: number;
  voice: number;
  audio?: number;
  stickers: number;
  gifs?: number;
  documents: number;
  unknown: number;
  extractionMode: 'native-selective';
};

export type MediaTypeSelection = Record<MediaType, boolean>;

export type ProcessingProgress = import('../lib/operationProgress').OperationProgress;

export type CompletionSummary = {
  saved: number;
  copied?: number;
  skipped: number;
  cancelled?: number;
  failed: number;
  filesystemTimestampFixed?: number;
  exifFixed?: number;
  mp4MetadataFixed?: number;
  scanned?: number;
  dateCorrected: number;
  dateCorrectionFailed: number;
  mayShowImportTime: number;
  cacheCleared: boolean;
  saveMethod?: SaveMethod;
  outputDirectory?: string | null;
  folderTreeUri?: string | null;
  results?: SaveFileResult[];
};

export type SaveMethod = 'scoped-media-store' | 'saf-custom-folder' | 'termux-parity';

type SaveDestinationMode = 'default-accurate-folder' | 'custom-folder';
export type OutputOrganizationMode = 'all-in-one' | 'by-type' | 'by-sender' | 'by-sender-and-type';
export type ExportLayout = 'all-in-one' | 'by-file-type';
export type DuplicateHandlingMode = 'keep-both' | 'skip-existing' | 'replace-existing';
export type AppAppearance = 'system' | 'light' | 'dark';
export type AppLanguagePreference = 'system' | 'en' | 'he';

export type OutputOrganizationSettings = {
  mode: OutputOrganizationMode;
  createExportTimestampFolder: boolean;
  duplicateHandling: DuplicateHandlingMode;
};

export type FileSelectionFilter = {
  from: string;
  newest: boolean;
  lastExportDay?: string;
  updatedAtIso: string;
};

export type FileSelectionFilterMemory = Record<string, FileSelectionFilter>;

export type PickedFolderResult = {
  treeUri: string;
  displayName?: string | null;
  persistedPermission: boolean;
  readablePathLabel?: string | null;
};

type PickedFolderTimestampSupportResult = {
  treeUri: string;
  canWriteFile: boolean;
  canCreateSubfolders: boolean;
  canSetFilesystemTimestamp: boolean;
  timestampVerified: boolean;
  cleanupSucceeded: boolean;
  displayName?: string | null;
  readablePathLabel?: string | null;
  reason?: string | null;
};

export type AppSettings = {
  baseFolder: string;
  useDefaultFolder: boolean;
  saveDestinationMode: SaveDestinationMode;
  defaultFolder?: PickedFolderResult | null;
  customFolder?: PickedFolderResult | null;
  customFolderTimestampSupport?: PickedFolderTimestampSupportResult | null;
  outputOrganization: OutputOrganizationSettings;
  onboardingCompleted: boolean;
  languagePreference: AppLanguagePreference;
  appearance: AppAppearance;
  useDynamicColors: boolean;
  sourceTimeZone?: string;
  alwaysUseMessageDate: boolean;
  developerMode: boolean;
  showTechnicalLogs: boolean;
  keepCacheAfterFailedRun: boolean;
  lastOutputFolder?: string | null;
  selectionFilters: FileSelectionFilterMemory;
};

export type ExportHistoryItem = {
  conversationId?: string;
  id: string;
  exportFingerprint?: string;
  detailsMissing?: boolean;
  exportTimestampIso: string;
  chatName: string;
  outputFolderPath: string;
  selectedSenders: string[];
  counts: {
    totalSaved: number;
    photos: number;
    videos: number;
    voice: number;
    stickers: number;
    documents: number;
    failed: number;
    cancelled?: number;
  };
  saveMethod: SaveMethod;
  outputDirectory?: string | null;
  folderTreeUri?: string | null;
  allFilesHadTimestampsFixed: boolean;
  savedFiles?: SaveFileResult[];
};

export type SaveFileResult = {
  filename: string;
  ok: boolean;
  entryId?: string;
  outcome?: 'saved' | 'skipped' | 'failed' | 'cancelled';
  outputDeleted?: boolean;
  outputDeleteFailed?: boolean;
  outputOwnershipUnknown?: boolean;
  dateVerification?: 'verified' | 'mtime-only' | 'unverified';
  targetTimestampMillis?: number | null;
  timestampSource?: DateSource | 'capture';
  embeddedTimestampMillis?: number | null;
  observedModifiedMillis?: number | null;
  destinationKind?: 'media-store' | 'document-provider' | 'legacy-path';
  outputDirectory?: string | null;
  exportDirectory?: string | null;
  exportDirectoryUri?: string | null;
  outputDirectoryUri?: string | null;
  groupedByFileType?: boolean;
  mimeType?: string | null;
  verificationReason?: string | null;
  replacementWarning?: string | null;
  insertedUri?: string | null;
  outputPath?: string | null;
  displayName?: string | null;
  mediaType?: MediaType;
  sourceDateIso?: string | null;
  sourceDateKind?: DateSource;
  sourceClockText?: string | null;
  sourceTranscriptPath?: string | null;
  sourceIsTranscript?: boolean;
  reconciled?: boolean;
  messageIndex?: number | null;
  senderName?: string | null;
  timeZone?: string | null;
  timeZoneAssumed?: boolean;
  datePrecision?: DatePrecision | null;
  originalTimestampMillis?: number;
  whatsAppDateIso?: string | null;
  dateAmbiguous?: boolean;
  copied?: boolean;
  setLastModifiedReturned?: boolean;
  actualLastModifiedMillis?: number | null;
  filesystemTimestampFixed?: boolean;
  mediaScannerCompleted?: boolean;
  scannedUri?: string | null;
  dateCorrectionVerified: boolean;
  galleryMaySortByImportTime: boolean;
  exifWritten?: boolean;
  mp4MetadataFixed?: boolean;
  mediaStoreIndexedExpectedDate?: boolean;
  retrieverDateBefore?: string | null;
  retrieverDateAfterRewrite?: string | null;
  retrieverDateAfterInsert?: string | null;
  mediaStoreDateTaken?: number | null;
  mediaStoreDateModified?: number | null;
  mediaStoreDateAdded?: number | null;
  mediaStoreValues?: Record<string, number | string | null> | null;
  boxesVerified?: boolean;
  sourcePath?: string | null;
  insertedSourcePath?: string | null;
  mp4RewriteFailureCode?: string | null;
  debugOriginalPath?: string | null;
  debugRewrittenPath?: string | null;
  failureReason?: string | null;
  failureCode?: import('../lib/pipelineErrors').PipelineErrorCode;
};
