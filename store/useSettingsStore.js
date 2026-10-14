import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const useSettingsStore = create(
  persist(
    (set) => ({
      theme: 'light',
      activeColor: 'pink',
      notificationsEnabled: true,

      setTheme: (theme) => set({ theme }),
      setActiveColor: (activeColor) => set({ activeColor }),
      setNotificationsEnabled: (notificationsEnabled) => set({ notificationsEnabled }),
      
      updateSettings: (newSettings) =>
        set((state) => ({
          ...state,
          ...newSettings,
        })),
    }),
    {
      name: 'fastme-settings-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);