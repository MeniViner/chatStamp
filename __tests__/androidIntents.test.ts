import { describe, expect, it } from 'vitest';
import { shouldShowOpenGallery } from '../src/native/openTargetLogic';

describe('android open-target fallbacks', () => {
  it('shows gallery only when a scanned media content URI exists', () => {
    expect(shouldShowOpenGallery()).toBe(false);
    expect(shouldShowOpenGallery([{ filename: 'IMG.jpg', ok: true, mediaType: 'photo', scannedUri: 'content://media/1', dateCorrectionVerified: true, galleryMaySortByImportTime: false }])).toBe(true);
    expect(shouldShowOpenGallery([{ filename: 'doc.pdf', ok: true, mediaType: 'document', scannedUri: undefined, dateCorrectionVerified: true, galleryMaySortByImportTime: false }])).toBe(false);
  });

});
