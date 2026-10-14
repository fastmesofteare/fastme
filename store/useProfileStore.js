// File: store/useProfileStore.js
// In-memory profile cache (zustand). It lets the Profile screen paint instantly with what the
// app already knows, then refresh quietly in the background. The existing AsyncStorage cache in
// profile.js stays as the second level that survives app restarts.
import { create } from 'zustand';

const MAX_ENTRIES = 25; // keep memory small, oldest profiles are dropped first

// One entry per (viewer, profile) pair, so one person's view never leaks to another account
export const profileCacheKey = (viewerId, targetId) => `${viewerId || 'anon'}:${targetId}`;

export const useProfileStore = create((set, get) => ({
  // key -> { profile, photos, posts, palsCount, viewerPremium, updatedAt }
  entries: {},

  getEntry: (key) => get().entries[key] || null,

  // Merge new pieces (profile / photos / posts / palsCount ...) into an entry
  setEntry: (key, patch) =>
    set((state) => {
      const next = {
        ...state.entries,
        [key]: { ...(state.entries[key] || {}), ...patch, updatedAt: Date.now() },
      };
      const keys = Object.keys(next);
      if (keys.length > MAX_ENTRIES) {
        keys
          .sort((a, b) => (next[a].updatedAt || 0) - (next[b].updatedAt || 0))
          .slice(0, keys.length - MAX_ENTRIES)
          .forEach((k) => delete next[k]);
      }
      return { entries: next };
    }),

  // Change a few fields of the stored profile (privacy toggles, bio ...)
  patchProfile: (key, patch) =>
    set((state) => {
      const entry = state.entries[key];
      if (!entry?.profile) return state;
      return {
        entries: {
          ...state.entries,
          [key]: { ...entry, profile: { ...entry.profile, ...patch }, updatedAt: Date.now() },
        },
      };
    }),

  // Call this on logout
  clear: () => set({ entries: {} }),
}));