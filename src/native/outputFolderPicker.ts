import type { PickedFolderResult } from '../types/media';
import { getChatStampNativeModule } from './chatStampNativeModule';

export function openOutputFolderPicker(chatStampRoot = false): Promise<PickedFolderResult | null> {
  return getChatStampNativeModule().openOutputFolderPickerAsync(chatStampRoot);
}
