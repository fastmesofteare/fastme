import { create } from 'zustand';
import { supabase } from '../confi/supabase';

export const useRatingStore = create((set, get) => ({
  // State
  ratings: [],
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
  setError: (error) => set({ error }),

  // Load ratings for a user
  loadRatings: async (userId) => {
    set({ loading: true, error: null });
    try {
      // Get all ratings for the user
      const { data: ratingsData, error: ratingsError } = await supabase
        .from('ratings')
        .select('*')
        .eq('rated_user_id', userId)
        .order('created_at', { ascending: false });

      if (ratingsError) throw ratingsError;

      // Get user profiles for ratings
      const ratingsWithProfiles = await Promise.all(
        (ratingsData || []).map(async (rating) => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url')
            .eq('id', rating.rater_id)
            .maybeSingle();
          return { ...rating, profile };
        })
      );

      // Calculate average rating
      const avgRating =
        ratingsWithProfiles.length > 0
          ? (ratingsWithProfiles.reduce((sum, r) => sum + r.rating, 0) / ratingsWithProfiles.length).toFixed(1)
          : 0;

      set({
        ratings: ratingsWithProfiles,
        averageRating: parseFloat(avgRating),
        loading: false,
      });
    } catch (error) {
      console.error('Error loading ratings:', error);
      set({ error: error.message, loading: false });
    }
  },

  // Get current user's rating for a specific user
  loadUserRating: async (currentUserId, ratedUserId) => {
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
            comment: comment.trim(),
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
            comment: comment.trim(),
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
    userRating: null,
    averageRating: 0,
    error: null,
  }),
}));