import { create } from 'zustand';
import { supabase } from '../confi/supabase';
import {
  upsertRequests,
  setRequestStatus as setSqliteStatus,
  getRequestsForUser,
  notifyRequestChange,
} from '../Sqlite/requestSqlite';

export const useRequestStore = create((set, get) => ({
  requests: [],
  loading: false,

  fetchRequests: async (userId, role = 'booker') => {
    if (!userId || userId === 'undefined') {
      console.warn('fetchRequests aborted: valid userId is required.');
      return;
    }

    set({ loading: true });

    // 1. Instant local load from SQLite cache
    try {
      const cached = await getRequestsForUser(userId);
      if (cached && cached.length) {
        set({ requests: cached });
      }
    } catch (cacheErr) {
      console.warn('SQLite read error:', cacheErr);
    }

    // 2. Fetch remote history from Supabase
    const column = role === 'booker' ? 'user_id' : 'provider_id';
    const { data, error } = await supabase
      .from('bookings')
      .select(`
        *,
        provider:profiles!bookings_provider_id_fkey(*),
        customer:profiles!bookings_user_id_fkey(*)
      `)
      .eq(column, userId)
      .order('created_at', { ascending: false });

    if (!error && data) {
      set({ requests: data, loading: false });
      await upsertRequests(data);
    } else {
      if (error) console.error('Supabase fetch error:', error);
      set({ loading: false });
    }
  },

  updateRequestStatusLocally: async (bookingId, status, updatedBooking = null) => {
    set((state) => {
      const exists = state.requests.some((b) => String(b.id) === String(bookingId));
      let nextRequests = [];

      if (exists) {
        nextRequests = state.requests.map((b) =>
          String(b.id) === String(bookingId)
            ? { ...b, ...(updatedBooking || {}), status }
            : b
        );
      } else if (updatedBooking) {
        nextRequests = [updatedBooking, ...state.requests];
      } else {
        nextRequests = state.requests;
      }

      return { requests: nextRequests };
    });

    await setSqliteStatus(bookingId, status, updatedBooking);
    notifyRequestChange({ id: bookingId, type: 'update', booking: updatedBooking });
  },

  handleRealtimeUpdate: (payload) => {
    const updated = payload.new;
    if (!updated?.id) return;
    get().updateRequestStatusLocally(updated.id, updated.status, updated);
  },
}));