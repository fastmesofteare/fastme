// store/useLiveTrackingStore.js
//
// Booking-scoped live location tracking.
//
// Key points:
// - Single source of truth for booking live tracking.
// - Only start a GPS watcher when role === 'provider' (explicit opt-in).
// - Customers open Live view -> subscription-only (no permission prompt).
// - Writes go only into bookings.provider_live_* or bookings.customer_live_*,
//   and never to profiles.latitude/longitude.
// - Cleanly removes watcher and Supabase channel on stop.
// - Caches last-known positions per booking+role in AsyncStorage for instant paint.

import { create } from 'zustand';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../confi/supabase';

const CACHE_PREFIX = 'fastme_live_loc_';
const WRITE_THROTTLE_MS = 3000; // minimum gap between DB writes

function cacheKeyFor(bookingId, role) {
  // role: 'provider' or 'customer'
  return `${CACHE_PREFIX}${bookingId}_${role}`;
}

export const useLiveTrackingStore = create((set, get) => ({
  bookingId: null,
  role: null, // 'provider' | 'customer'
  active: false,
  permissionDenied: false,
  error: null,

  myLocation: null, // { latitude, longitude } — this device's live pos (if watcher started)
  counterpartLocation: null, // other party's live pos (from DB events or cache)

  watcher: null,
  bookingChannel: null,
  lastWriteAt: 0,

  // small helpers exposed for screens
  setCounterpartLocation: (loc) => {
    set({ counterpartLocation: loc });
    try {
      const { bookingId, role } = get();
      // Cache counterpart under the counterpart role key
      if (bookingId && role) {
        const counterpartRole = role === 'provider' ? 'customer' : 'provider';
        AsyncStorage.setItem(`${CACHE_PREFIX}${bookingId}_${counterpartRole}`, JSON.stringify(loc)).catch(() => {});
      }
    } catch (e) {}
  },

  // Hydrate cached myLocation + counterpart quickly (safe to call any time).
  hydrateFromCache: async (bookingId, role) => {
    try {
      if (!bookingId || !role) return;
      const mineRaw = await AsyncStorage.getItem(cacheKeyFor(bookingId, role));
      if (mineRaw) {
        set({ myLocation: JSON.parse(mineRaw) });
      }
      const counterpartRole = role === 'provider' ? 'customer' : 'provider';
      const otherRaw = await AsyncStorage.getItem(cacheKeyFor(bookingId, counterpartRole));
      if (otherRaw) {
        set({ counterpartLocation: JSON.parse(otherRaw) });
      }
    } catch (e) {
      // ignore cache errors
    }
  },

  /**
   * Start live-tracking for a booking.
   *
   * bookingId (string|number) required.
   * role: 'provider' | 'customer'.
   * booking (optional): booking record object (used to check status quickly if provided).
   *
   * Behaviour:
   * - For provider: requests permission, starts device watcher, writes booking.provider_live_* fields.
   * - For customer: does not request permission and does not start device watcher by default;
   *   still subscribes to booking changes and updates counterpartLocation from DB updates.
   *
   * Returns true on success, false on failure (e.g. permission denied for provider).
   */
  startLiveTracking: async (bookingId, role, booking = null) => {
    if (!bookingId || !role) return false;

    const allowedStatuses = ['accepted', 'on_the_way'];

    // If booking object provided, check status first. Otherwise fetch booking record.
    let bookingRow = booking;
    try {
      if (!bookingRow) {
        const { data, error } = await supabase
          .from('bookings')
          .select('id, status, provider_live_latitude, provider_live_longitude, customer_live_latitude, customer_live_longitude')
          .eq('id', bookingId)
          .maybeSingle();
        if (!error) bookingRow = data;
      }
    } catch (e) {
      // ignore — we'll still subscribe and react to updates
    }

    const status = bookingRow?.status;
    if (status && !allowedStatuses.includes(status)) {
      set({ error: 'Live tracking is only available for an active booking.' });
      return false;
    }

    const { active: wasActive, bookingId: curBookingId } = get();
    if (wasActive && curBookingId === bookingId) return true; // already tracking this booking

    // Stop any previous tracking session first
    await get().stopLiveTracking();

    set({ bookingId, role, error: null, permissionDenied: false });

    // --- subscription to booking updates (both provider/customer do this) ---
    try {
      const channelName = `live-track-${bookingId}-${Date.now()}`;
      const channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'bookings', filter: `id=eq.${bookingId}` },
          (payload) => {
            const b = payload.new;
            // Stop tracking when booking is no longer active
            if (b.status && !allowedStatuses.includes(b.status)) {
              get().stopLiveTracking();
              return;
            }

            const counterpartIsProvider = role === 'customer';
            const lat = counterpartIsProvider ? b.provider_live_latitude : b.customer_live_latitude;
            const lng = counterpartIsProvider ? b.provider_live_longitude : b.customer_live_longitude;
            if (lat != null && lng != null) {
              const loc = { latitude: lat, longitude: lng };
              set({ counterpartLocation: loc });
              // cache it
              const counterpartRole = counterpartIsProvider ? 'provider' : 'customer';
              AsyncStorage.setItem(cacheKeyFor(bookingId, counterpartRole), JSON.stringify(loc)).catch(() => {});
            }
          }
        )
        .subscribe();

      set({ bookingChannel: channel });
    } catch (err) {
      console.warn('startLiveTracking: failed to create booking channel', err?.message || err);
    }

    // If role === 'provider', request permission and start GPS watcher that writes to bookings
    if (role === 'provider') {
      try {
        const { status: existing } = await Location.getForegroundPermissionsAsync();
        let status = existing;
        if (status !== 'granted') {
          const req = await Location.requestForegroundPermissionsAsync();
          status = req.status;
        }
        if (status !== 'granted') {
          set({ permissionDenied: true, error: 'Location permission is required for live tracking.' });
          return false;
        }
      } catch (err) {
        set({ error: err?.message || String(err) });
        return false;
      }

      // Start device watcher
      try {
        const watcher = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 3000,
            distanceInterval: 8,
          },
          (loc) => {
            const coord = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
            set({ myLocation: coord });
            AsyncStorage.setItem(cacheKeyFor(bookingId, role), JSON.stringify(coord)).catch(() => {});

            const now = Date.now();
            if (now - get().lastWriteAt < WRITE_THROTTLE_MS) return;
            set({ lastWriteAt: now });

            const columns = {
              provider_live_latitude: coord.latitude,
              provider_live_longitude: coord.longitude,
              live_tracking_active: true,
              live_updated_at: new Date().toISOString(),
              provider_live_updated_at: new Date().toISOString(),
            };

            supabase
              .from('bookings')
              .update(columns)
              .eq('id', bookingId)
              .then(({ error }) => {
                if (error) console.warn('live location write failed:', error.message || error);
              })
              .catch((e) => console.warn('live location write promise error', e));
          }
        );

        set({ watcher, active: true });
        return true;
      } catch (err) {
        set({ error: err?.message || String(err) });
        await get().stopLiveTracking();
        return false;
      }
    } else {
      // customer: subscription-only mode — we don't request permission or start watcher
      set({ active: true });
      return true;
    }
  },

  // Stop tracking completely (remove watcher & channel, clear DB live fields relevant to the role)
  stopLiveTracking: async () => {
    const { watcher, bookingChannel, bookingId, role } = get();

    if (watcher) {
      try {
        watcher.remove();
      } catch (e) {}
    }

    if (bookingChannel) {
      try {
        await supabase.removeChannel(bookingChannel);
      } catch (e) {}
    }

    if (bookingId && role) {
      // Clear the live fields for the role that WAS writing (provider or customer)
      const columns =
        role === 'provider'
          ? { provider_live_latitude: null, provider_live_longitude: null, provider_live_updated_at: null }
          : { customer_live_latitude: null, customer_live_longitude: null, customer_live_updated_at: null };

      try {
        await supabase
          .from('bookings')
          .update({ ...columns, live_tracking_active: false })
          .eq('id', bookingId);
      } catch (e) {
        // don't block cleanup if DB write fails
      }
    }

    set({
      watcher: null,
      bookingChannel: null,
      active: false,
      bookingId: null,
      role: null,
      myLocation: null,
      counterpartLocation: null,
      lastWriteAt: 0,
      permissionDenied: false,
      error: null,
    });
  },
}));