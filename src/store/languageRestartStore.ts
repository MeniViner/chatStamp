import { create } from 'zustand';
import type { AppLanguagePreference } from '../types/media';

type LanguageRestartState = {
  required: boolean;
  promptOpen: boolean;
  platformPreference: AppLanguagePreference | null;
  setPlatformPreference: (preference: AppLanguagePreference | null) => void;
  setRequired: (required: boolean, showPrompt?: boolean) => void;
  requestPrompt: () => void;
  dismiss: () => void;
};

export const useLanguageRestartStore = create<LanguageRestartState>((set) => ({
  required: false,
  promptOpen: false,
  platformPreference: null,
  setPlatformPreference: (platformPreference) => set({ platformPreference }),
  setRequired: (required, showPrompt = false) => set((state) => ({
    required,
    promptOpen: required && (showPrompt || state.promptOpen)
  })),
  requestPrompt: () => set((state) => ({ promptOpen: state.required })),
  dismiss: () => set({ promptOpen: false })
}));
