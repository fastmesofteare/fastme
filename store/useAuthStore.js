// store/useAuthStore.js
import { create } from 'zustand';
import { supabase } from '../confi/supabase';

export const useAuthStore = create((set, get) => ({
  // State
  currentUser: null,
  currentUserProfile: null,
  authLoading: false,
  authError: null,
  profilePopupShown: false, // per-session flag to avoid repeated nags

  // Actions
  setCurrentUser: (user) => set({ currentUser: user }),
  setCurrentUserProfile: (profile) => set({ currentUserProfile: profile }),
  setAuthLoading: (loading) => set({ authLoading: loading }),
  setAuthError: (error) => set({ authError: error }),
  setProfilePopupShown: (shown) => set({ profilePopupShown: shown }),

  // Initialize auth - returns user or null
  initializeAuth: async () => {
    set({ authLoading: true, authError: null });
    try {
      const sessionResult = await Promise.race([
        supabase.auth.getSession(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('AUTH_TIMEOUT')), 8000)
        ),
      ]);

      const session = sessionResult?.data?.session;

      if (!session?.user) {
        set({ currentUser: null, currentUserProfile: null, authLoading: false });
        return null;
      }

      // Time-box profile fetch so slow DB doesn't block startup
      const { data: profile, error: profileError } = await Promise.race([
        supabase
          .from('profiles')
          .select('id, full_name, avatar_url, bio, country, state, local_government_area')
          .eq('id', session.user.id)
          .maybeSingle(),
        new Promise((resolve) =>
          setTimeout(() => resolve({ data: null, error: new Error('PROFILE_TIMEOUT') }), 5000)
        ),
      ]);

      if (profileError) {
        console.warn('Profile fetch failed/timed out, continuing without it:', profileError.message);
      }

      set({
        currentUser: session.user,
        currentUserProfile: profile || null,
        authLoading: false,
      });

      return session.user;
    } catch (error) {
      console.error('Auth initialization error:', error);

      if (error.message === 'AUTH_TIMEOUT') {
        try {
          // Local-only sign out to avoid hanging on malformed session
          await supabase.auth.signOut({ scope: 'local' });
        } catch (_) {}
      }

      set({ authError: error.message, authLoading: false, currentUser: null, currentUserProfile: null });
      return null;
    }
  },

  logout: async () => {
    try {
      await supabase.auth.signOut();
      set({ currentUser: null, currentUserProfile: null, authError: null, profilePopupShown: false });
      return true;
    } catch (error) {
      console.error('Logout error:', error);
      set({ authError: error.message });
      return false;
    }
  },

  reset: () => set({ currentUser: null, currentUserProfile: null, authError: null, profilePopupShown: false }),
}));