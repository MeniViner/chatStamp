import { describe, expect, it, vi } from 'vitest';
import { openExportFolderBestEffort, openSavedFileBestEffort } from '../src/native/androidIntents';

const mocks = vi.hoisted(() => ({ folder: vi.fn(), file: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('../src/native/chatStampNativeModule', () => ({
  getChatStampNativeModule: () => ({ openFolderTargetAsync: mocks.folder, openScannedMediaAsync: mocks.file })
}));

describe('export folder browsing', () => {
  it('submits the exact persisted directory URI together with the original SAF tree grant', async () => {
    const treeUri = 'content://test.provider/tree/opaque-39';
    const outputDirectory = 'opaque-39/Chat/Export';
    const documentUri = `${treeUri}/document/export-489`;
    mocks.folder.mockResolvedValueOnce({ opened: true });
    await expect(openExportFolderBestEffort({ outputDirectory, folderTreeUri: treeUri, savedFiles: [{
      filename: 'photo.jpg', ok: true, dateCorrectionVerified: false, galleryMaySortByImportTime: false,
      exportDirectory: outputDirectory, exportDirectoryUri: documentUri
    }] })).resolves.toBe('opened');
    expect(mocks.folder).toHaveBeenLastCalledWith(expect.objectContaining({ treeUri, documentUri, path: outputDirectory }));
  });

  it('uses the recorded legacy path and tree once if the provider rejects opening', async () => {
    const treeUri = 'content://test.provider/tree/opaque-39';
    mocks.folder.mockRejectedValueOnce(new Error('revoked'));
    await expect(openExportFolderBestEffort({ outputFolderPath: 'opaque-39/Chat/Export', folderTreeUri: treeUri }))
      .resolves.toBe('manual-fallback');
    expect(mocks.folder).toHaveBeenLastCalledWith(expect.objectContaining({ treeUri, documentUri: null, path: 'opaque-39/Chat/Export' }));
  });

  it('uses the exact public path from a MediaStore receipt', async () => {
    const outputDirectory = '/storage/emulated/0/Download/ChatStamp/Chat/Export';
    mocks.folder.mockResolvedValueOnce({ opened: true });
    await expect(openExportFolderBestEffort({ outputDirectory, outputFolderPath: '/storage/emulated/0/Download/ChatStamp/Chat' }))
      .resolves.toBe('opened');
    expect(mocks.folder).toHaveBeenLastCalledWith(expect.objectContaining({ treeUri: null, documentUri: null, path: outputDirectory }));
  });

  it('reports an external viewer failure when Android cannot open a saved file', async () => {
    mocks.file.mockResolvedValueOnce({ opened: false });
    await expect(openSavedFileBestEffort({ ok: true, filename: 'audit.jpg', insertedUri: 'content://media/1', mediaType: 'photo', dateCorrectionVerified: true, galleryMaySortByImportTime: false })).resolves.toBe('manual-fallback');
  });
});
