import { create } from 'zustand';
import { supabase } from '../confi/supabase';
import {
  getProfileFromSqlite,
  saveProfileToSqlite,
  getPhotosFromSqlite,
  savePhotosToSqlite,
} from '../Sqlite/profileSqlite';

export const useProfileStore = create((set, get) => ({
  profileData: null,
  photos: [],
  loading: false,

  fetchProfile: async (userId, viewerIsPremium = false, isOwnProfile = false) => {
    if (!userId) return;

    // Load instantly from SQLite cache
    const cachedProfile = await getProfileFromSqlite(userId);
    const cachedPhotos = await getPhotosFromSqlite(userId);

    if (cachedProfile) {
      set({ profileData: cachedProfile, photos: cachedPhotos });
    } else {
      set({ loading: true });
    }

    // Refresh from Supabase in background
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        const safeData = isOwnProfile
          ? data
          : { ...data, email: null, phone: viewerIsPremium ? data.phone : null };

        await saveProfileToSqlite(safeData);
        set({ profileData: safeData, loading: false });
      } else {
        set({ loading: false });
      }
    } catch (err) {
      console.warn('Network profile fetch failed, using cached state:', err);
      set({ loading: false });
    }
  },

  fetchPhotos: async (userId) => {
    try {
      const { data: photos, error } = await supabase
        .from('posts')
        .select('image_url')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) throw error;

      const urls = photos?.map((p) => p.image_url).filter(Boolean) || [];
      await savePhotosToSqlite(userId, urls);
      set({ photos: urls });
    } catch (err) {
      console.warn('Network photos fetch failed:', err);
    }
  },

  updateProfileState: async (updates) => {
    const current = get().profileData;
    if (!current) return;

    const updated = { ...current, ...updates };
    set({ profileData: updated });
    await saveProfileToSqlite(updated);
  },

  resetProfileState: () => set({ profileData: null, photos: [], loading: false }),
}));