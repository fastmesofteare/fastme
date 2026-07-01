import { create } from 'zustand';
import { supabase } from '../confi/supabase';

export const useAuthStore = create((set, get) => ({
  // State
  currentUser: null,
  authLoading: false,
  authError: null,

  // Actions
  setCurrentUser: (user) => set({ currentUser: user }),
  setAuthLoading: (loading) => set({ authLoading: loading }),
  setAuthError: (error) => set({ authError: error }),

  // Initialize auth - FIXED to return user
  initializeAuth: async () => {
    set({ authLoading: true, authError: null });
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      if (!session?.user) {
        set({ currentUser: null, authLoading: false });
        return null;
      }

      set({ currentUser: session.user, authLoading: false });
      return session.user; // Return the user
    } catch (error) {
      console.error('Auth initialization error:', error);
      set({ authError: error.message, authLoading: false, currentUser: null });
      return null;
    }
  },

  logout: async () => {
    try {
      await supabase.auth.signOut();
      set({ currentUser: null, authError: null });
      return true;
    } catch (error) {
      console.error('Logout error:', error);
      set({ authError: error.message });
      return false;
    }
  },

  reset: () => set({ currentUser: null, authError: null }),
}));