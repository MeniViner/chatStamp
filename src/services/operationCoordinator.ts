import { AppState } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { requestNotificationPermission } from '../native/notificationPermission';
import { getChatStampNativeModule, type NativeSharedZipResult, type OperationSnapshot } from '../native/chatStampNativeModule';
import { openOutputFolderPicker } from '../native/outputFolderPicker';
import { usePipelineStore } from '../store/pipelineStore';
import { useHistoryStore, createExportHistoryItem } from '../store/historyStore';
import { useSettingsStore } from '../store/settingsStore';
import { clearWorkingDirectory, importWhatsAppZip } from './importService';
import { runSavePipeline, summarizeNativeSave } from './pipelineService';
import { asPipelineError, PipelineError } from '../lib/pipelineErrors';
import { createOperationId, isTerminalProgress } from '../lib/operationProgress';
import { displayOutputChatName, localizedOutputFolderLabels, outputChatName, type OutputFolderLabels } from '../lib/outputOrganization';
import { archiveImport, prepareConversationExport, persistConversationExport, forgetConversationExport } from '../store/conversationStore';
import type { AppSettings, CompletionSummary, ExportLayout } from '../types/media';
import i18n from '../i18n';
import type { TranscriptChoice } from '../lib/transcriptDetection';
import { logger } from '../lib/logger';
import { getSelectedSaveCandidates } from '../store/selectionLogic';

let importTask: Promise<void> | null = null;
let importId: string | null = null;
let startingImport = false;
let saveTask: Promise<void> | null = null;
let lastSavePolicy: SavePolicy | null = null;
let restoreTask: Promise<void> | null = null;
let drainingShare = false;
let shareSignalPending = false;
let startupTask: Promise<void> | null = null;
let incomingShare: NativeSharedZipResult | null = null;
let restartingApp = false;
let drainIdle: Promise<void> = Promise.resolve();
let importRevision = 0;
let importTransition: Promise<void> = Promise.resolve();
let pendingImportTransitions = 0;
const shareListeners = new Set<() => void>();
const retainedImportSources = new Set<string>();

/** Serialize ownership changes, without holding the queue during extraction. */
function transitionImport<T>(action: () => Promise<T>): Promise<T> {
  pendingImportTransitions++;
  startingImport = true;
  const transition = importTransition.then(action);
  importTransition = transition.then(() => undefined, () => undefined);
  return transition.finally(() => {
    pendingImportTransitions--;
    startingImport = pendingImportTransitions > 0;
  });
}

export type SaveIntent = Readonly<{
  revision: number; importOperationId?: string; workingDirectory: string; archiveFingerprint: string;
  retry?: boolean;
  policy: SavePolicy;
}>;

type SavePolicy = Readonly<{
  settings: AppSettings; folderLabels: OutputFolderLabels; chatFolderName: string;
  notificationTitle: string; notificationCancelLabel: string;
  exportLayout?: ExportLayout;
}>;

function captureSavePolicy(zipName?: string, exportLayout?: ExportLayout): SavePolicy {
  const current = useSettingsStore.getState().settings;
  const folderLabels = localizedOutputFolderLabels((key) => i18n.t(key));
  return {
    settings: { ...current, outputOrganization: { ...current.outputOrganization },
      defaultFolder: current.defaultFolder ? { ...current.defaultFolder } : current.defaultFolder,
      customFolder: current.customFolder ? { ...current.customFolder } : current.customFolder },
    ...(exportLayout ? { exportLayout } : {}),
    folderLabels, chatFolderName: displayOutputChatName(zipName, folderLabels),
    notificationTitle: i18n.t('operation.notificationTitle'), notificationCancelLabel: i18n.t('operation.cancel')
  };
}

export function captureSaveIntent(exportLayout?: ExportLayout): SaveIntent | null {
  if (restartingApp || startingImport || importTask || saveTask) return null;
  const state = usePipelineStore.getState();
  return state.stage === 'selectFiles' && state.workingDirectory && state.archiveFingerprint
    ? { revision: importRevision, importOperationId: state.importOperationId,
      workingDirectory: state.workingDirectory, archiveFingerprint: state.archiveFingerprint,
      policy: captureSavePolicy(state.zipName, exportLayout) } : null;
}

function isCurrentSaveIntent(intent: SaveIntent): boolean {
  const state = usePipelineStore.getState();
  return !restartingApp && !startingImport && !importTask && !saveTask && !incomingShare
    && state.stage === (intent.retry ? 'results' : 'selectFiles') && intent.revision === importRevision
    && intent.importOperationId === state.importOperationId && intent.workingDirectory === state.workingDirectory
    && intent.archiveFingerprint === state.archiveFingerprint;
}

export async function authorizeExportDestination(intent: SaveIntent, isPending = () => true): Promise<SaveIntent | null> {
  const { settings } = intent.policy;
  if (settings.saveDestinationMode !== 'custom-folder') {
    // The default destination is Download/ChatStamp, written through
    // MediaStore. It needs no Android folder grant, so saving never stops to
    // ask for one; a folder grant left over from 0.2.4 is simply ignored.
    return isPending() && isCurrentSaveIntent(intent) ? intent : null;
  }
  const existing = settings.customFolder;
  if (!isPending() || !isCurrentSaveIntent(intent)) return null;
  const hasAccess = existing && await getChatStampNativeModule().hasOutputFolderAccessAsync(existing.treeUri);
  if (!isPending() || !isCurrentSaveIntent(intent)) return null;
  if (hasAccess) return intent;
  const folder = await openOutputFolderPicker(false);
  if (!isPending() || !isCurrentSaveIntent(intent)) return null;
  if (!folder) return null;
  if (!folder.persistedPermission) throw new PipelineError('PERMISSION_LOST');
  const patch = { customFolder: folder, customFolderTimestampSupport: null };
  await useSettingsStore.getState().updateSettings(patch);
  return { ...intent, policy: { ...intent.policy, settings: { ...settings, ...patch } } };
}

export async function retrySaving(ids: readonly string[]): Promise<void> {
  const state = usePipelineStore.getState();
  if (state.stage !== 'results' || !state.workingDirectory || !state.archiveFingerprint) return;
  const current = captureSavePolicy(state.zipName, lastSavePolicy?.exportLayout);
  const policy = lastSavePolicy ? { ...lastSavePolicy, settings: { ...current.settings,
    outputOrganization: lastSavePolicy.settings.outputOrganization,
    alwaysUseMessageDate: lastSavePolicy.settings.alwaysUseMessageDate
  } } : current;
  const intent = await authorizeExportDestination({ retry: true, revision: importRevision, policy,
    workingDirectory: state.workingDirectory, archiveFingerprint: state.archiveFingerprint, importOperationId: state.importOperationId });
  if (!intent || !isCurrentSaveIntent(intent)) return;
  usePipelineStore.getState().prepareSave(ids);
  await startSaving(intent);
}

/** Hold share intake in native storage until the next JS runtime starts. */
export async function reserveAppRestart(): Promise<() => void> {
  if (restartingApp) throw new PipelineError('IO_ERROR', 'A restart is already pending.');
  restartingApp = true;
  let released = false;
  const release = () => { if (released) return; released = true; restartingApp = false; void drainSharedZip(); };
  try {
    await drainIdle;
    if (startingImport || importTask || saveTask || restoreTask || incomingShare) {
      throw new PipelineError('IO_ERROR', 'Finish the current operation or shared import first.');
    }
    return release;
  } catch (error) { release(); throw error; }
}

export function pendingSharedZip(): NativeSharedZipResult | null { return incomingShare; }
export function observePendingShare(listener: () => void): () => void {
  shareListeners.add(listener);
  return () => { shareListeners.delete(listener); };
}
function changedShare() { shareListeners.forEach((listener) => listener()); }

export async function chooseZip(): Promise<void> {
  if (restartingApp) return;
  try {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/zip', 'application/x-zip-compressed'], copyToCacheDirectory: false, multiple: false
    });
    if (!result.canceled) await beginImport(result.assets[0].uri, result.assets[0].name);
  } catch (error) { usePipelineStore.getState().setError(error); }
}

export async function beginImport(uri: string, name: string, transcriptChoice?: TranscriptChoice): Promise<void> {
  if (restartingApp || saveTask || usePipelineStore.getState().stage === 'saving') return;
  const started = await transitionImport(async () => {
    try {
      if (restartingApp || saveTask || usePipelineStore.getState().stage === 'saving') return null;
      await discardImportLocked(uri === usePipelineStore.getState().zipUri);
      if (saveTask || usePipelineStore.getState().stage === 'saving') return null;
      const id = createOperationId('import');
      importId = id;
      const state = usePipelineStore.getState();
      state.setZip({ uri, name });
      state.startProgress(id, 'import');
      state.setStage('analyzing');
      const task = (async () => {
        let cleaningStaleResult = false;
        let staleWorkingDirectory: string | undefined;
        try {
          const result = await importWhatsAppZip({ zipUri: uri, zipName: name, operationId: id, transcriptChoice,
            timeZone: useSettingsStore.getState().settings.sourceTimeZone,
            onProgress: (event) => { if (importId === id) usePipelineStore.getState().setProgress(event); } });
          staleWorkingDirectory = result.workingDirectory;
          if (importId === id && result.conversationImport) {
            const conversation = await archiveImport(result.conversationImport, undefined, (output) =>
              getChatStampNativeModule().canReadSourceAsync(output.uri)).catch((error: unknown) => {
                logger.warn('conversationArchiveUnavailable', error);
                return undefined;
              });
            if (importId === id) {
              usePipelineStore.getState().setImportResult({ ...result, ...(conversation ? { conversation } : {}) });
              return;
            }
          } else if (importId === id) {
            usePipelineStore.getState().setImportResult(result);
            return;
          }
          cleaningStaleResult = true;
          staleWorkingDirectory = result.workingDirectory;
          await getChatStampNativeModule().releaseImportAsync(id, result.workingDirectory,
            retainedImportSources.has(id) ? '' : uri);
        } catch (error) {
          if (cleaningStaleResult) {
            usePipelineStore.setState({ workingDirectory: staleWorkingDirectory, importOperationId: id });
            throw error;
          }
          if (staleWorkingDirectory) {
            try {
              await getChatStampNativeModule().releaseImportAsync(id, staleWorkingDirectory, retainedImportSources.has(id) ? '' : uri);
            } catch {
              usePipelineStore.setState({ workingDirectory: staleWorkingDirectory, importOperationId: id });
            }
          }
          if (importId !== id) return;
          if (asPipelineError(error).code === 'CANCELLED') usePipelineStore.getState().reset();
          else usePipelineStore.getState().setError(error);
        }
      })();
      importTask = task;
      return { id, task };
    } catch (error) {
      usePipelineStore.getState().setError(error);
      return null;
    }
  });
  if (!started) return;
  const { id, task } = started;
  try { await task; }
  catch (error) {
    if (importId === id || usePipelineStore.getState().importOperationId === id) usePipelineStore.getState().setError(error);
  }
  finally { if (importTask === task) importTask = null; }
}

export async function discardImport(keepSource = false): Promise<void> {
  return transitionImport(() => discardImportLocked(keepSource));
}

/** Called only inside transitionImport so cleanup cannot reset a replacement. */
async function discardImportLocked(keepSource = false): Promise<void> {
  const native = getChatStampNativeModule();
  if (usePipelineStore.getState().stage === 'saving' || saveTask) return;
  importRevision++;
  lastSavePolicy = null;
  const retained = await native.getOperationSnapshotAsync();
  if (retained?.progress.kind === 'save' && retained.result) {
    await restoreSave();
    const remaining = await native.getOperationSnapshotAsync();
    if (remaining?.progress.kind === 'save' && remaining.result) {
      throw new PipelineError('IO_ERROR', 'The completed save must be stored in history before replacing it.');
    }
  }
  // Parsing may have published a completed import while the native snapshot or
  // history gate was awaited. Read its actual directory before invalidating it.
  const state = usePipelineStore.getState();
  if (state.stage === 'saving' || saveTask) return;
  const previousId = importId ?? state.importOperationId ?? state.progress?.operationId;
  const previousTask = importTask;
  importId = null;
  if (previousTask && previousId) {
    if (keepSource) retainedImportSources.add(previousId);
    try {
      await native.cancelOperationAsync(previousId);
      await previousTask;
    } finally { retainedImportSources.delete(previousId); }
  }
  if (state.workingDirectory) {
    if (keepSource) {
      if (!await clearWorkingDirectory(state.workingDirectory)) {
        throw new PipelineError('IO_ERROR', 'The previous import working files could not be removed.');
      }
    }
    else await native.releaseImportAsync(previousId ?? '', state.workingDirectory, state.zipUri ?? '');
  } else if (!keepSource && state.zipUri) {
    await native.releaseSourceAsync(state.zipUri);
  }
  if (state.progress?.kind === 'import' && isTerminalProgress(state.progress)) {
    await native.acknowledgeOperationAsync(state.progress.operationId);
  }
  state.reset();
}

export async function cancelCurrentOperation(): Promise<void> {
  const state = usePipelineStore.getState();
  if (state.stage !== 'analyzing') {
    if (state.progress) await getChatStampNativeModule().cancelOperationAsync(state.progress.operationId);
    return;
  }
  const cancelledId = state.progress?.operationId ?? importId ?? state.importOperationId;
  const pendingImport = importTask;
  await transitionImport(async () => {
    const current = usePipelineStore.getState();
    if (!cancelledId || (importId ?? current.importOperationId ?? current.progress?.operationId) !== cancelledId) return;
    try {
      importId = null;
      await getChatStampNativeModule().cancelOperationAsync(cancelledId);
      await pendingImport;
      await discardImportLocked();
    } catch (error) { usePipelineStore.getState().setError(error); }
  });
}

export async function startSaving(intent?: SaveIntent): Promise<void> {
  if (restartingApp || startingImport || importTask) return;
  if (saveTask) return saveTask;
  const initial = usePipelineStore.getState();
  if (intent && !isCurrentSaveIntent(intent)) return;
  if (!initial.archiveFingerprint || !initial.workingDirectory) {
    initial.setError(new PipelineError('IO_ERROR'));
    return;
  }
  if (getSelectedSaveCandidates(initial.mediaFiles, initial.selectedSenders, initial.selectedMediaTypes,
    initial.pendingSaveIds ?? initial.selectedFileIds).length === 0) {
    initial.setError(new PipelineError('IO_ERROR', 'Reimport the export before saving when no retry inputs remain.'));
    return;
  }
  const operationId = createOperationId('save');
  const policy = intent?.policy ?? lastSavePolicy ?? captureSavePolicy(initial.zipName);
  lastSavePolicy = policy;
  initial.startProgress(operationId, 'save');
  initial.setStage('saving');
  const task = (async () => {
    try {
      // Optional: without it the foreground service still saves, only its progress notification is hidden.
      await requestNotificationPermission().catch(() => undefined);
      await prepareConversationExport(operationId, initial.conversation);
      const completion = await runSavePipeline({
        files: initial.mediaFiles, selectedSenders: initial.selectedSenders,
        selectedMediaTypes: initial.selectedMediaTypes, selectedFileIds: initial.pendingSaveIds ?? initial.selectedFileIds,
        archiveFingerprint: initial.archiveFingerprint!, workingDirectory: initial.workingDirectory,
        sourceUri: initial.zipUri, operationId, chatName: outputChatName(initial.zipName),
        ...policy,
        onProgress: (event) => usePipelineStore.getState().setProgress(event)
      });
      await finishSave(completion, { archiveFingerprint: initial.archiveFingerprint!, chatName: outputChatName(initial.zipName),
        workingDirectory: initial.workingDirectory, sourceUri: initial.zipUri, operationId,
        folderTreeUri: policy.settings.saveDestinationMode === 'custom-folder' ? policy.settings.customFolder?.treeUri : null });
    } catch (error) { usePipelineStore.getState().setError(error); }
  })();
  saveTask = task;
  try { await task; } finally { if (saveTask === task) saveTask = null; void drainSharedZip(); }
}

async function finishSave(completion: CompletionSummary, context: {
  archiveFingerprint: string; chatName: string; operationId: string; workingDirectory?: string; sourceUri?: string;
  folderTreeUri?: string | null;
}) {
  const settings = useSettingsStore.getState();
  const state = usePipelineStore.getState();
  const folder = completion.outputDirectory ?? '';
  const conversationId = await persistConversationExport(context.operationId, completion);
  await useHistoryStore.getState().addHistoryItem(createExportHistoryItem({
    ...(conversationId ? { conversationId } : {}),
    completion, files: state.mediaFiles, selectedFileIds: state.pendingSaveIds ?? state.selectedFileIds,
    selectedMediaTypes: state.selectedMediaTypes, selectedSenders: state.selectedSenders,
    chatName: context.chatName, outputFolderPath: folder, archiveFingerprint: context.archiveFingerprint,
    workingDirectory: context.workingDirectory,
    folderTreeUri: completion.saveMethod === 'saf-custom-folder' ? completion.folderTreeUri ?? context.folderTreeUri ?? null : null
  }));
  if (folder) await settings.updateSettings({ lastOutputFolder: folder });
  if (completion.cacheCleared && context.workingDirectory) {
    try {
      await getChatStampNativeModule().releaseImportAsync(
        state.importOperationId ?? context.operationId, context.workingDirectory, context.sourceUri ?? '');
    } catch {
      completion = { ...completion, cacheCleared: false };
    }
  }
  usePipelineStore.getState().setCompletion(completion);
  await getChatStampNativeModule().acknowledgeOperationAsync(context.operationId);
  await forgetConversationExport(context.operationId).catch((error: unknown) => logger.warn('conversationExportCleanupFailed', error));
}

export function retryCompletedCleanup(): Promise<void> {
  return transitionImport(async () => {
    const state = usePipelineStore.getState();
    const completed = state.completion;
    if (state.stage !== 'results' || !completed || completed.cacheCleared || completed.failed || completed.cancelled) return;
    if (!state.workingDirectory) throw new PipelineError('IO_ERROR');
    await getChatStampNativeModule().releaseImportAsync(state.importOperationId ?? '', state.workingDirectory, state.zipUri ?? '');
    if (usePipelineStore.getState().completion === completed && usePipelineStore.getState().stage === 'results') {
      state.setCompletion({ ...completed, cacheCleared: true });
    }
  });
}

async function restoreSave(): Promise<void> {
  if (saveTask || restoreTask) return;
  const task = (async () => {
    const snapshot = await getChatStampNativeModule().getOperationSnapshotAsync();
    if (!snapshot || snapshot.progress.kind !== 'save') return;
    applySnapshot(snapshot);
    if (snapshot.result && isTerminalProgress(snapshot.progress)) {
      const completion = await summarizeNativeSave(snapshot.result, snapshot.workingDirectory);
      await finishSave(completion, { archiveFingerprint: snapshot.archiveFingerprint ?? '',
        chatName: snapshot.chatName ?? outputChatName(), operationId: snapshot.progress.operationId,
        workingDirectory: snapshot.workingDirectory, sourceUri: snapshot.sourceUri });
    } else if (snapshot.error) {
      usePipelineStore.getState().setError(new PipelineError(snapshot.error.code, snapshot.error.message, snapshot.error.missingBytes));
    }
  })();
  restoreTask = task;
  try { await task; } catch (error) { usePipelineStore.getState().setError(error); }
  finally { if (restoreTask === task) restoreTask = null; }
}

function applySnapshot(snapshot: OperationSnapshot) {
  const state = usePipelineStore.getState();
  if (state.workingDirectory !== snapshot.workingDirectory || state.archiveFingerprint !== snapshot.archiveFingerprint) {
    usePipelineStore.setState({ mediaFiles: [], selectedSenders: [], selectedFileIds: new Set(), pendingSaveIds: undefined,
      importOperationId: undefined });
  }
  if (state.progress?.operationId !== snapshot.progress.operationId) state.startProgress(snapshot.progress.operationId, 'save');
  usePipelineStore.setState({ workingDirectory: snapshot.workingDirectory, archiveFingerprint: snapshot.archiveFingerprint,
    zipUri: snapshot.sourceUri, zipName: snapshot.chatName, stage: 'saving' });
  usePipelineStore.getState().setProgress(snapshot.progress);
}

export async function acceptSharedZip(): Promise<void> {
  if (saveTask || usePipelineStore.getState().stage === 'saving') return;
  if (incomingShare && (incomingShare.errorCode || !incomingShare.sourceUri)) {
    await dismissSharedZip();
    return;
  }
  const share = incomingShare;
  incomingShare = null;
  changedShare();
  if (share?.sourceUri) await beginImport(share.sourceUri, share.filename ?? i18n.t('import.sharedExportName'));
  void drainSharedZip();
}

export async function dismissSharedZip(): Promise<void> {
  const share = incomingShare;
  incomingShare = null;
  changedShare();
  if (share?.sourceUri && share.sourceUri !== usePipelineStore.getState().zipUri) {
    await getChatStampNativeModule().releaseSourceAsync(share.sourceUri);
  }
  void drainSharedZip();
}

async function drainSharedZip(): Promise<void> {
  if (restartingApp) { shareSignalPending = true; return; }
  if (drainingShare) { shareSignalPending = true; return; }
  if (incomingShare || saveTask || usePipelineStore.getState().stage === 'saving') return;
  drainingShare = true;
  let resolveIdle: () => void = () => undefined;
  drainIdle = new Promise<void>((resolve) => { resolveIdle = resolve; });
  try {
    const share = await getChatStampNativeModule().consumePendingSharedZipAsync();
    if (!share.received) return;
    if (restartingApp) {
      incomingShare = share; changedShare(); return;
    }
    const state = usePipelineStore.getState();
    const hasWork = startingImport || importTask || saveTask || state.stage === 'saving' || state.stage === 'selectFiles'
      || (state.workingDirectory && (state.stage === 'settings' || state.stage === 'history'));
    if (share.errorCode || !share.sourceUri) {
      const code = share.errorCode ?? 'PERMISSION_LOST';
      if (hasWork) {
        incomingShare = { ...share, errorCode: code };
        changedShare();
      } else {
        if (share.sourceUri && share.sourceUri !== state.zipUri) await getChatStampNativeModule().releaseSourceAsync(share.sourceUri);
        state.setError(new PipelineError(code));
      }
    } else if (hasWork) {
      incomingShare = share;
      changedShare();
    } else {
      void beginImport(share.sourceUri, share.filename ?? i18n.t('import.sharedExportName')).finally(() => { void drainSharedZip(); });
    }
  } catch (error) {
    const state = usePipelineStore.getState();
    if (startingImport || importTask || saveTask || state.stage === 'saving' || state.stage === 'selectFiles'
      || (state.workingDirectory && (state.stage === 'settings' || state.stage === 'history'))) {
      incomingShare = { received: true, errorCode: asPipelineError(error).code };
      changedShare();
    } else state.setError(error);
  }
  finally {
    drainingShare = false;
    resolveIdle();
    if (shareSignalPending && !restartingApp) { shareSignalPending = false; void drainSharedZip(); }
  }
}

export function attachPipelineRuntime(): () => void {
  const native = getChatStampNativeModule();
  let initializing = true;
  const shared = native.addListener('onSharedZip', () => { if (!initializing) void drainSharedZip(); });
  const progress = native.addListener('onSaveProgress', (event) => {
    if (saveTask) return;
    const state = usePipelineStore.getState();
    if (state.progress?.operationId !== event.operationId) state.startProgress(event.operationId, 'save');
    state.setProgress(event);
    if (isTerminalProgress(event)) void restoreSave().then(drainSharedZip);
    else state.setStage('saving');
  });
  const active = AppState.addEventListener('change', (value) => {
    if (value === 'active' && !restartingApp) void restoreSave().then(drainSharedZip);
  });
  if (!startupTask) startupTask = (async () => {
      await restoreSave();
      const snapshot = await native.getOperationSnapshotAsync();
      if (snapshot?.progress.kind === 'import' && !importTask && !isTerminalProgress(snapshot.progress)) {
        await native.cancelOperationAsync(snapshot.progress.operationId);
      }
      await native.cleanupStaleJobsAsync();
    })();
  void startupTask.catch((error: unknown) => logger.warn('Runtime recovery failed', error)).finally(() => {
    initializing = false;
    void drainSharedZip();
  });
  return () => { shared.remove(); progress.remove(); active.remove(); };
}
