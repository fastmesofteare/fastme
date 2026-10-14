import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../confi/supabase';

export const useRatingStore = create(
  persist(
    (set, get) => ({
      // State
      ratings: [],
      ratingsCount: 0,
      userRating: null,
      averageRating: 0,
      loading: false,
      submitting: false,
      error: null,

      // Actions
      setRatings: (ratings) => set({ ratings }),
      setUserRating: (rating) => set({ userRating: rating }),
      setAverageRating: (avg) => set({ averageRating: avg }),
      setLoading: (loading) => set({ loading }),
      setSubmitting: (submitting) => set({ submitting }),
      setRatingsCount: (count) => set({ ratingsCount: count }),
      setError: (error) => set({ error }),

      // Load ratings for a user
      loadRatings: async (userId) => {
        if (!userId) return;
        set({ loading: true, error: null });
        try {
          // Get all ratings for the user
          const { data: ratingsData, error: ratingsError } = await supabase
            .from('ratings')
            .select('*')
            .eq('rated_user_id', userId)
            .order('created_at', { ascending: false });

          if (ratingsError) throw ratingsError;

          // Batch-load rater profiles
          const raterIds = [...new Set((ratingsData || []).map(r => r.rater_id).filter(Boolean))];

          let profilesById = {};
          if (raterIds.length > 0) {
            const { data: profilesData, error: profilesError } = await supabase
              .from('profiles')
              .select('id, full_name, avatar_url')
              .in('id', raterIds);

            if (profilesError) {
              console.warn('loadRatings: failed to batch-load rater profiles:', profilesError.message);
            } else {
              (profilesData || []).forEach((p) => { profilesById[p.id] = p; });
            }
          }

          const ratingsWithProfiles = (ratingsData || []).map((rating) => ({
            ...rating,
            profile: profilesById[rating.rater_id] || null,
          }));

          // Calculate average rating
          const avgRating =
            ratingsWithProfiles.length > 0
              ? (ratingsWithProfiles.reduce((sum, r) => sum + r.rating, 0) / ratingsWithProfiles.length).toFixed(1)
              : 0;

          set({
            ratings: ratingsWithProfiles,
            ratingsCount: ratingsWithProfiles.length,
            averageRating: parseFloat(avgRating),
            loading: false,
          });
        } catch (error) {
          console.error('Error loading ratings:', error);
          // Keep existing ratings stored locally if fetch fails
          set({ error: error.message, loading: false });
        }
      },

      // Get current user's rating for a specific user
      loadUserRating: async (currentUserId, ratedUserId) => {
        if (!currentUserId || !ratedUserId) return;
        try {
          const { data, error } = await supabase
            .from('ratings')
            .select('*')
            .eq('rater_id', currentUserId)
            .eq('rated_user_id', ratedUserId)
            .maybeSingle();

          if (error) throw error;
          set({ userRating: data });
        } catch (error) {
          console.error('Error loading user rating:', error);
        }
      },

      // Submit or update rating
      submitRating: async (currentUserId, ratedUserId, rating, comment) => {
        set({ submitting: true, error: null });
        try {
          const existingRating = get().userRating;

          if (existingRating) {
            // Update existing rating
            const { error } = await supabase
              .from('ratings')
              .update({
                rating,
                comment: comment ? comment.trim() : '',
                updated_at: new Date().toISOString(),
              })
              .eq('id', existingRating.id);

            if (error) throw error;
          } else {
            // Create new rating
            const { error } = await supabase
              .from('ratings')
              .insert({
                rater_id: currentUserId,
                rated_user_id: ratedUserId,
                rating,
                comment: comment ? comment.trim() : '',
              });

            if (error) throw error;
          }

          // Reload ratings
          await get().loadRatings(ratedUserId);
          set({ submitting: false });
          return true;
        } catch (error) {
          console.error('Error submitting rating:', error);
          set({ error: error.message, submitting: false });
          return false;
        }
      },

      // Delete rating
      deleteRating: async (ratingId, ratedUserId) => {
        try {
          const { error } = await supabase
            .from('ratings')
            .delete()
            .eq('id', ratingId);

          if (error) throw error;

          // Reload ratings
          await get().loadRatings(ratedUserId);
        } catch (error) {
          console.error('Error deleting rating:', error);
          throw error;
        }
      },

      // Reset
      reset: () => set({
        ratings: [],
        ratingsCount: 0,
        userRating: null,
        averageRating: 0,
        error: null,
      }),
    }),
    {
      name: 'fastme-rating-storage', // Unique key for storage
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        // Persist ratings and calculations while ignoring temporary loading states
        ratings: state.ratings,
        ratingsCount: state.ratingsCount,
        averageRating: state.averageRating,
        userRating: state.userRating,
      }),
    }
  )
);