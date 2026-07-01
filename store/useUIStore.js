import { create } from 'zustand';

export const useUIStore = create((set) => ({
  // Avatar menu
  showAvatarMenu: false,
  selectedAvatar: null,

  // Create post modal
  showCreatePost: false,

  // Actions
  setShowAvatarMenu: (show) => set({ showAvatarMenu: show }),
  setSelectedAvatar: (avatar) => set({ selectedAvatar: avatar }),
  setShowCreatePost: (show) => set({ showCreatePost: show }),

  // Reset
  reset: () => set({
    showAvatarMenu: false,
    selectedAvatar: null,
    showCreatePost: false,
  }),
}));