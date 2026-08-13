import { create } from 'zustand';
import { supabase } from '../confi/supabase';

export const useProviderStore = create((set, get) => ({
  // State
  providers: [],
  activeBooking: null,
  loading: false,
  refreshing: false,
  error: null,

  // Search state
  searchQuery: '',
  searchResults: [],
  searching: false,

  // UI state
  showLocationModal: false,
  showSearchModal: false,
  showQuickProfile: false,
  selectedProfile: null,
  menuPostId: null,

  // Badges
  unreadCount: 0,
  requestBadge: 0,
  showActionsMenu: false,

  // Actions
  setProviders: (providers) => set({ providers }),
  setActiveBooking: (booking) => set({ activeBooking: booking }),
  setLoading: (loading) => set({ loading }),
  setRefreshing: (refreshing) => set({ refreshing }),
  setError: (error) => set({ error }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setSearchResults: (results) => set({ searchResults: results }),
  setSearching: (searching) => set({ searching }),
  setShowLocationModal: (show) => set({ showLocationModal: show }),
  setShowSearchModal: (show) => set({ showSearchModal: show }),
  setShowQuickProfile: (show) => set({ showQuickProfile: show }),
  setSelectedProfile: (profile) => set({ selectedProfile: profile }),
  setUnreadCount: (count) => set({ unreadCount: count }),
  setRequestBadge: (count) => set({ requestBadge: count }),
  setShowActionsMenu: (show) => set({ showActionsMenu: show }),

  // Load providers – filters by 500 m radius (address mode) or by LGA (lga mode)
  loadProviders: async (userId, location, locationScope, userLga) => {
    set({ loading: true, error: null });
    try {
      // Distance in km between two lat/lng points (Haversine)
      const haversineKm = (lat1, lng1, lat2, lng2) => {
        if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLng = (lng2 - lng1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      };

      const getMajorArea = (address) => {
        if (!address) return 'Nearby';
        const first = address.split(',')[0].trim();
        return first.replace(/road|rd|street|st|avenue|ave|close|crescent|junction/gi, '').trim();
      };

      let query = supabase
        .from('profiles')
        .select('id,full_name,avatar_url,latitude,longitude,user_role,profession,address,bio,lga,local_government_area')
        .eq('user_role', 'artisan')
        .neq('id', userId);

      // When in LGA mode, server-side filter by lga column
      const normalizedUserLga = (userLga || '').toLowerCase().trim();
      if (locationScope === 'lga' && normalizedUserLga) {
        query = query.or(`lga.ilike.%${normalizedUserLga}%,local_government_area.ilike.%${normalizedUserLga}%`);
      }

      const { data: providers, error } = await query;
      if (error) throw error;

      const { data: bookings } = await supabase
        .from('bookings')
        .select('provider_id,status')
        .eq('user_id', userId)
        .in('status', ['pending', 'accepted']);

      const bookingMap = new Map(bookings?.map(b => [b.provider_id, b]) || []);

      const RADIUS_KM = 0.5; // 500 m

      const providersWithDistance = providers
        .map(p => {
          const dist = haversineKm(location?.lat, location?.lng, p.latitude, p.longitude);
          return {
            ...p,
            distance: dist,
            bookingStatus: bookingMap.get(p.id)?.status || null,
            area: getMajorArea(p.address),
          };
        })
        .filter(p => {
          // In address mode: keep only providers within 500 m (or those with no coordinates)
          if (locationScope === 'address' && location?.lat && location?.lng) {
            return p.distance !== null && p.distance <= RADIUS_KM;
          }
          // LGA mode: server already filtered; keep all returned rows
          return true;
        });

      set({ providers: providersWithDistance, loading: false });
    } catch (error) {
      console.error('loadProviders error:', error);
      set({ error: error.message, loading: false });
    }
  },

  // Load active booking
  loadActiveBooking: async (userId) => {
    try {
      const { data } = await supabase
        .from('bookings')
        .select('*, profiles!provider_id(full_name, phone, latitude, longitude, avatar_url, profession)')
        .eq('user_id', userId)
        .in('status', ['accepted', 'fulfilled'])
        .order('updated_at', { ascending: false })
        .limit(1);

      if (data?.length) {
        set({ activeBooking: data[0] });
      } else {
        set({ activeBooking: null });
      }
    } catch (error) {
      console.error('loadActiveBooking error:', error);
    }
  },

  // Search providers
  searchProviders: async (query) => {
    set({ searchQuery: query });
    if (query.length < 2) {
      set({ searchResults: [] });
      return;
    }

    set({ searching: true });
    try {
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, address, user_role, profession')
        .eq('user_role', 'artisan')
        .or(`full_name.ilike.%${query}%,address.ilike.%${query}%,profession.ilike.%${query}%`)
        .limit(15);

      set({ searchResults: data || [], searching: false });
    } catch (error) {
      console.error('searchProviders error:', error);
      set({ searching: false });
    }
  },

  // Handle booking request
  sendBookingRequest: async (userId, providerId, userLocation, locationAddress) => {
    try {
      const { error } = await supabase
        .from('bookings')
        .insert({
          user_id: userId,
          provider_id: providerId,
          status: 'pending',
          user_latitude: userLocation.lat,
          user_longitude: userLocation.lng,
          user_address: locationAddress,
        });

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('sendBookingRequest error:', error);
      throw error;
    }
  },

  // Cancel booking request
  cancelBookingRequest: async (userId, providerId) => {
    try {
      await supabase
        .from('bookings')
        .delete()
        .eq('user_id', userId)
        .eq('provider_id', providerId);
      return true;
    } catch (error) {
      console.error('cancelBookingRequest error:', error);
      throw error;
    }
  },

  // Update badges
  updateBadges: async (userId) => {
    try {
      const { count: unread } = await supabase
        .from('chat_messages')
        .select('*', { count: 'exact' })
        .eq('to_user', userId)
        .eq('is_read', false);

      const { data: pendingRequests } = await supabase
        .from('bookings')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'pending');

      set({ unreadCount: unread || 0, requestBadge: pendingRequests?.length || 0 });
    } catch (error) {
      console.error('updateBadges error:', error);
    }
  },

  // Reset
  reset: () => set({
    providers: [],
    activeBooking: null,
    searchQuery: '',
    searchResults: [],
    showLocationModal: false,
    showSearchModal: false,
    showQuickProfile: false,
    selectedProfile: null,
  }),
}));