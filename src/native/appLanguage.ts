import { Platform } from 'react-native';
import type { AppLanguagePreference } from '../types/media';
import { logger } from '../lib/logger';
import { getChatStampNativeModule } from './chatStampNativeModule';

export type PlatformAppLanguage = { preference: AppLanguagePreference; language: 'en' | 'he' };

export function supportsSystemAppLanguage(): boolean {
  return Platform.OS === 'android' && Number(Platform.Version) >= 33;
}

export async function openAppLanguageSettings(): Promise<'opened' | 'unsupported'> {
  if (!supportsSystemAppLanguage()) return 'unsupported';
  try {
    if (await getChatStampNativeModule().openAppLocaleSettingsAsync()) return 'opened';
  } catch (error) {
    logger.warn('openAppLanguageSettingsFailed', error);
  }
  return 'unsupported';
}

export async function getPlatformAppLanguage(): Promise<PlatformAppLanguage | null> {
  if (!supportsSystemAppLanguage()) return null;
  try {
    return await getChatStampNativeModule().getAppLocaleStateAsync();
  } catch (error) {
    logger.warn('getPlatformAppLanguageFailed', error);
    return null;
  }
}

export async function setPlatformAppLanguage(preference: AppLanguagePreference): Promise<void> {
  if (supportsSystemAppLanguage()) await getChatStampNativeModule().setAppLocalePreferenceAsync(preference);
}
