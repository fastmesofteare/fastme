// zustand/uiZustand.js
// Same as the old store/useUIStore.js — no persistence needed here, this
// is transient screen UI state, not data worth caching.
import { create } from 'zustand';

export const useUIStore = create((set) => ({
  showAvatarMenu: false,
  selectedAvatar: null,

  showCreatePost: false,

  setShowAvatarMenu: (show) => set({ showAvatarMenu: show }),
  setSelectedAvatar: (avatar) => set({ selectedAvatar: avatar }),
  setShowCreatePost: (show) => set({ showCreatePost: show }),

  reset: () =>
    set({
      showAvatarMenu: false,
      selectedAvatar: null,
      showCreatePost: false,
    }),
}));