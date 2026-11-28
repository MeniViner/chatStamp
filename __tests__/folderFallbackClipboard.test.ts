import { describe, expect, it, vi } from 'vitest';
import { openFolderBestEffort, openSavedFileBestEffort } from '../src/native/androidIntents';

const mocks = vi.hoisted(() => ({ copy: vi.fn(), folder: vi.fn(), file: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-clipboard', () => ({ setStringAsync: mocks.copy }));
vi.mock('../src/native/chatStampNativeModule', () => ({
  getChatStampNativeModule: () => ({ openFolderTargetAsync: mocks.folder, openScannedMediaAsync: mocks.file })
}));

describe('folder and media fallback preserve clipboard', () => {
  it('uses the recorded tree grant and preserves the clipboard if the provider rejects opening', async () => {
    const treeUri = 'content://test.provider/tree/opaque-39';
    mocks.folder.mockRejectedValueOnce(new Error('revoked'));
    await expect(openFolderBestEffort('opaque-39/chatStamp/export', { treeUri, persistedPermission: true })).resolves.toBe('manual-fallback');
    expect(mocks.folder).toHaveBeenCalledWith(expect.objectContaining({ treeUri, path: 'opaque-39/chatStamp/export' }));
    expect(mocks.copy).not.toHaveBeenCalled();
  });
  it('preserves clipboard when the media viewer cannot open a saved file', async () => {
    mocks.file.mockResolvedValueOnce({ opened: false });
    await expect(openSavedFileBestEffort({ ok: true, filename: 'audit.jpg', insertedUri: 'content://media/1', mediaType: 'photo', dateCorrectionVerified: true, galleryMaySortByImportTime: false })).resolves.toBe('manual-fallback');
    expect(mocks.copy).not.toHaveBeenCalled();
  });
});
