// store/useProviderStore.js

import { create } from 'zustand';
import { supabase } from '../confi/supabase';

// Set to your Edge Function URL to have the client immediately notify the Edge function
const EDGE_NOTIFY_URL =
  'https://bwugvwbkuynncfdgwqyg.supabase.co/functions/v1/send-booking-notification';

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

const CACHE_TTL_MS = {
  providers: 20000,
  activeBooking: 8000,
  activeProviderBooking: 8000,
  badges: 8000,
  myJobsCompleted: 8000,
};

const lastFetchedAt = {
  providers: {},
  activeBooking: {},
  activeProviderBooking: {},
  badges: {},
  myJobsCompleted: {},
};

function isCacheFresh(bucket, key, force) {
  if (force) return false;

  const ts = lastFetchedAt[bucket][key];

  if (!ts) return false;

  return Date.now() - ts < CACHE_TTL_MS[bucket];
}

function markFetched(bucket, key) {
  lastFetchedAt[bucket][key] = Date.now();
}

function invalidateCache(bucket, key) {
  if (key) {
    delete lastFetchedAt[bucket][key];
  } else {
    lastFetchedAt[bucket] = {};
  }
}

function isRecentlyOnline(timestamp) {
  if (!timestamp) return false;

  return (
    Date.now() - new Date(timestamp).getTime() <= ONLINE_WINDOW_MS
  );
}

async function fetchRatingsSummaryForProviders(providerIds) {
  if (!Array.isArray(providerIds) || providerIds.length === 0) {
    return {};
  }

  const { data, error } = await supabase
    .from('ratings')
    .select('rated_user_id, rating')
    .in('rated_user_id', providerIds);

  if (error) {
    console.error(
      'fetchRatingsSummaryForProviders error:',
      error
    );

    return {};
  }

  const map = {};

  (data || []).forEach((r) => {
    const id = r.rated_user_id;

    if (!map[id]) {
      map[id] = {
        count: 0,
        sum: 0,
      };
    }

    map[id].count += 1;
    map[id].sum += Number(r.rating) || 0;
  });

  Object.keys(map).forEach((id) => {
    map[id].avg = map[id].count
      ? map[id].sum / map[id].count
      : 0;
  });

  return map;
}

async function notifyEdgeFunction(booking) {
  if (
    !EDGE_NOTIFY_URL ||
    EDGE_NOTIFY_URL.includes('YOUR_EDGE_FUNCTION_URL')
  ) {
    console.log(
      'notifyEdgeFunction: EDGE_NOTIFY_URL not configured; skipping immediate notify.'
    );

    return {
      ok: false,
      reason: 'no_edge_url',
    };
  }

  try {
    const res = await fetch(EDGE_NOTIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        record: booking,
      }),
    });

    const body = await res.json().catch(() => null);

    console.log(
      'notifyEdgeFunction response',
      res.status,
      body
    );

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        body,
      };
    }

    return {
      ok: true,
      status: res.status,
      body,
    };
  } catch (err) {
    console.error(
      'notifyEdgeFunction error',
      err
    );

    return {
      ok: false,
      error: err,
    };
  }
}

function phoneMatchCandidates(rawNumber) {
  const digits = String(rawNumber || '').replace(/\D/g, '');
  if (!digits) return [];

  const candidates = new Set([digits]);
  if (digits.length > 10) {
    candidates.add(digits.slice(-10));
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    candidates.add(digits.slice(1));
  }

  return Array.from(candidates);
}

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export const useProviderStore = create((set, get) => ({
  providers: [],

  activeBooking: null,

  activeProviderBooking: null,

  loading: false,

  refreshing: false,

  unreadCount: 0,

  requestBadge: 0,

  myJobsCompleted: 0,

  contacts: [],

  contactsLoading: false,

  setRefreshing: (refreshing) =>
    set({
      refreshing,
    }),

  // ============================================================
  // LOAD PROVIDERS
  // ============================================================

  loadProviders: async (
    userId,
    location,
    { force = false } = {}
  ) => {
    if (!userId) return;

    if (isCacheFresh('providers', userId, force)) {
      return get().providers;
    }

    set({
      loading: true,
    });

    try {
      const {
        data: profiles,
        error,
      } = await supabase
        .from('profiles')
        .select(`
  id,
  full_name,
  avatar_url,
  latitude,
  longitude,
  profession,
  address,
  country,
  country_code,
  state,
  state_code,
  local_government_area,
  lga_normalized,
  bio,
  is_provider,
  is_available,
  is_online,
  is_verified,
  updated_at,
  last_seen,
  rating,
  jobs_completed
`)
        .neq('id', userId)
        .eq('is_provider', true);

      if (error) {
        throw error;
      }

      const providerIds = (profiles || [])
        .map((p) => p.id)
        .filter(Boolean);

      const [
        bookingsRes,
        ratingsSummary,
      ] = await Promise.all([
        supabase
          .from('bookings')
          .select(
            'id, provider_id, user_id, status'
          )
          .in('provider_id', providerIds)
          .in('status', [
            'pending',
            'accepted',
          ]),

        fetchRatingsSummaryForProviders(
          providerIds
        ),
      ]);

      const allActiveBookings =
        bookingsRes?.data || [];

      const bookingMap = {};
      const activeBookingMap = {};

      allActiveBookings.forEach((b) => {
        if (b.user_id === userId) {
          bookingMap[b.provider_id] = {
            status: b.status,
            id: b.id,
          };
        }

        if (
          !activeBookingMap[b.provider_id]
        ) {
          activeBookingMap[b.provider_id] =
            [];
        }

        activeBookingMap[
          b.provider_id
        ].push(b.status);
      });

      const annotated = (
        profiles || []
      ).map((p) => {
        const agg =
          ratingsSummary[p.id] || {
            count: 0,
            avg: Number(p.rating) || 0,
          };

        return {
          ...p,

          bookingStatus:
            bookingMap[p.id]?.status || null,

          booking_id:
            bookingMap[p.id]?.id || null,

          hasActiveBookings:
            Array.isArray(
              activeBookingMap[p.id]
            ) &&
            activeBookingMap[p.id]
              .length > 0,

          jobs_completed:
            p.jobs_completed ?? 0,

          is_online:
            isRecentlyOnline(
              p.last_seen
            ) ||
            !!p.is_online,

          is_verified:
            p.is_verified === true,

          rating_count:
            agg.count || 0,

          rating_avg:
            agg.avg || 0,
        };
      });

      set({
        providers: annotated,
        loading: false,
      });

      markFetched(
        'providers',
        userId
      );

      return annotated;
    } catch (e) {
      console.error(
        'loadProviders error:',
        e
      );

      set({
        providers: [],
        loading: false,
      });
    }
  },

  // ============================================================
  // LOAD REGISTERED CONTACTS
  // ============================================================

  loadRegisteredContacts: async (userId, rawPhoneNumbers) => {
    if (!userId || !Array.isArray(rawPhoneNumbers) || rawPhoneNumbers.length === 0) {
      set({ contacts: [], contactsLoading: false });
      return [];
    }

    set({ contactsLoading: true });

    try {
      const candidateSet = new Set();
      rawPhoneNumbers.forEach((num) => {
        phoneMatchCandidates(num).forEach((c) => candidateSet.add(c));
      });
      const candidates = Array.from(candidateSet);

      if (candidates.length === 0) {
        set({ contacts: [], contactsLoading: false });
        return [];
      }

      const batches = chunkArray(candidates, 250);
      const matchedById = {};

      for (const batch of batches) {
        const { data, error } = await supabase
          .from('profiles')
          .select(`
  id,
  full_name,
  avatar_url,
  phone,
  latitude,
  longitude,
  profession,
  is_online,
  is_verified,
  last_seen,
  rating,
  jobs_completed
`)
          .neq('id', userId)
          .in('phone', batch);

        if (error) throw error;

        (data || []).forEach((p) => {
          matchedById[p.id] = p;
        });
      }

      const matched = Object.values(matchedById);
      const matchedIds = matched.map((p) => p.id);
      const ratingsSummary = await fetchRatingsSummaryForProviders(matchedIds);

      const shaped = matched.map((p) => {
        const agg = ratingsSummary[p.id] || {
          count: 0,
          avg: Number(p.rating) || 0,
        };

        return {
          ...p,
          jobs_completed: p.jobs_completed ?? 0,
          is_online: isRecentlyOnline(p.last_seen) || !!p.is_online,
          is_verified: p.is_verified === true,
          rating_count: agg.count || 0,
          rating_avg: agg.avg || 0,
        };
      });

      set({
        contacts: shaped,
        contactsLoading: false,
      });

      return shaped;
    } catch (e) {
      console.error('loadRegisteredContacts error:', e);

      set({
        contacts: [],
        contactsLoading: false,
      });

      return [];
    }
  },

  // ============================================================
  // INVALIDATE CACHES
  // ============================================================

  invalidateCaches: (userId) => {
    invalidateCache(
      'providers',
      userId
    );

    invalidateCache(
      'activeBooking',
      userId
    );

    invalidateCache(
      'activeProviderBooking',
      userId
    );

    invalidateCache(
      'badges',
      userId
    );

    invalidateCache(
      'myJobsCompleted',
      userId
    );
  },

  // ============================================================
  // ACCEPT BOOKING (Guards 25-second expiry limit)
  // ============================================================

  acceptBookingRequest: async (
    bookingId,
    providerId
  ) => {
    // 1. Check if the booking has expired
    const { data: bookingRecord, error: checkError } = await supabase
      .from('bookings')
      .select('id, expires_at, status')
      .eq('id', bookingId)
      .maybeSingle();

    if (checkError) {
      console.error('acceptBookingRequest fetch error:', checkError);
      throw checkError;
    }

    if (!bookingRecord) {
      throw new Error('Booking request does not exist.');
    }

    if (bookingRecord.status !== 'pending') {
      throw new Error('This request is no longer pending.');
    }

    if (bookingRecord.expires_at) {
      const isExpired = new Date(bookingRecord.expires_at).getTime() <= Date.now();
      if (isExpired) {
        // Mark as expired in db immediately
        await supabase
          .from('bookings')
          .update({ status: 'expired', updated_at: new Date().toISOString() })
          .eq('id', bookingId);

        throw new Error('This booking request has expired.');
      }
    }

    if (providerId) {
      const {
        data: existingAccepted,
        error: existingError,
      } = await supabase
        .from('bookings')
        .select('id')
        .eq(
          'provider_id',
          providerId
        )
        .eq('status', 'accepted')
        .neq('id', bookingId)
        .limit(1);

      if (existingError) {
        console.error(
          'acceptBookingRequest existing-check error:',
          existingError
        );

        throw existingError;
      }

      if (
        existingAccepted &&
        existingAccepted.length > 0
      ) {
        throw new Error(
          'You must complete the first booking.'
        );
      }
    }

    const {
      data,
      error,
    } = await supabase
      .from('bookings')
      .update({
        status: 'accepted',
        updated_at: new Date().toISOString(),
      })
      .eq('id', bookingId)
      .eq('status', 'pending')
      .select()
      .maybeSingle();

    if (error) {
      console.error(
        'acceptBookingRequest error:',
        error
      );

      throw error;
    }

    if (!data) {
      throw new Error(
        'This request is no longer pending.'
      );
    }

    if (providerId) {
      get().invalidateCaches(
        providerId
      );

      await get().updateBadges(
        providerId,
        {
          force: true,
        }
      );
    }

    return data;
  },

  // ============================================================
  // REJECT BOOKING
  // ============================================================

  rejectBookingRequest: async (
    bookingId,
    providerId
  ) => {
    const {
      data,
      error,
    } = await supabase
      .from('bookings')
      .update({
        status: 'rejected',
        updated_at: new Date().toISOString(),
      })
      .eq('id', bookingId)
      .eq('status', 'pending')
      .select()
      .maybeSingle();

    if (error) {
      console.error(
        'rejectBookingRequest error:',
        error
      );

      throw error;
    }

    if (!data) {
      throw new Error(
        'This request is no longer pending.'
      );
    }

    if (providerId) {
      get().invalidateCaches(
        providerId
      );

      await get().updateBadges(
        providerId,
        {
          force: true,
        }
      );
    }

    return data;
  },

  // ============================================================
  // COMPLETE BOOKING
  // ============================================================

  completeBookingRequest: async (
    bookingId,
    providerId
  ) => {
    const {
      data,
      error,
    } = await supabase
      .from('bookings')
      .update({
        status: 'completed',
        updated_at: new Date().toISOString(),
      })
      .eq('id', bookingId)
      .eq('status', 'accepted')
      .select()
      .maybeSingle();

    if (error) {
      console.error(
        'completeBookingRequest error:',
        error
      );

      throw error;
    }

    if (!data) {
      throw new Error(
        'This booking is no longer active.'
      );
    }

    if (providerId) {
      const {
        data: profile,
        error: profileError,
      } = await supabase
        .from('profiles')
        .select(
          'jobs_completed'
        )
        .eq('id', providerId)
        .maybeSingle();

      if (profileError) {
        console.error(
          'completeBookingRequest profile fetch error:',
          profileError
        );
      } else {
        const nextCount =
          (profile?.jobs_completed || 0) +
          1;

        const {
          error: updateError,
        } = await supabase
          .from('profiles')
          .update({
            jobs_completed:
              nextCount,
          })
          .eq(
            'id',
            providerId
          );

        if (updateError) {
          console.error(
            'completeBookingRequest jobs_completed update error:',
            updateError
          );
        } else {
          set({
            myJobsCompleted:
              nextCount,
          });

          markFetched(
            'myJobsCompleted',
            providerId
          );
        }
      }

      get().invalidateCaches(
        providerId
      );

      await get().updateBadges(
        providerId,
        {
          force: true,
        }
      );
    }

    return data;
  },

  // ============================================================
  // LOAD MY COMPLETED JOBS
  // ============================================================

  loadMyJobsCompleted: async (
    userId,
    { force = false } = {}
  ) => {
    if (!userId) return;

    if (
      isCacheFresh(
        'myJobsCompleted',
        userId,
        force
      )
    ) {
      return get()
        .myJobsCompleted;
    }

    const {
      data,
      error,
    } = await supabase
      .from('profiles')
      .select(
        'jobs_completed'
      )
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error(
        'loadMyJobsCompleted error:',
        error
      );

      return;
    }

    set({
      myJobsCompleted:
        data?.jobs_completed || 0,
    });

    markFetched(
      'myJobsCompleted',
      userId
    );
  },

  // ============================================================
  // SEND BOOKING REQUEST (25-second expiry)
  // ============================================================

  sendBookingRequest: async (
    userId,
    providerId,
    userLocation,
    locationAddress,
    description,
    serviceName = 'General Service'
  ) => {
    const {
      data: customerProfile,
      error: profileError,
    } = await supabase
      .from('profiles')
      .select(
        'full_name, phone'
      )
      .eq('id', userId)
      .maybeSingle();

    if (profileError) {
      console.warn(
        'sendBookingRequest: failed to fetch customer profile',
        profileError
      );
    }

    const bookingData = {
      user_id: userId,

      provider_id: providerId,

      status: 'pending',

      user_latitude:
        userLocation?.lat ?? null,

      user_longitude:
        userLocation?.lng ?? null,

      user_address:
        locationAddress ?? null,

      customer_lat:
        userLocation?.lat ?? null,

      customer_lng:
        userLocation?.lng ?? null,

      customer_address:
        locationAddress ?? null,

      customer_name:
        customerProfile?.full_name ||
        'Customer',

      customer_phone:
        customerProfile?.phone ||
        null,

      customer_latitude:
        userLocation?.lat ?? null,

      customer_longitude:
        userLocation?.lng ?? null,

      description:
        description || null,

      message:
        description || null,

      service:
        serviceName ||
        'General Service',

      created_at:
        new Date().toISOString(),

      // Sets exact 25-second countdown window
      expires_at:
        new Date(
          Date.now() + 25 * 1000
        ).toISOString(),

      type: 'booking',
    };

    try {
      const {
        data,
        error,
      } = await supabase
        .from('bookings')
        .insert([
          bookingData,
        ])
        .select()
        .maybeSingle();

      if (error) {
        console.error(
          'sendBookingRequest insert error:',
          error
        );

        throw error;
      }

      set({
        activeBooking:
          data || null,
      });

      invalidateCache(
        'activeBooking',
        userId
      );

      set((state) => ({
        providers:
          state.providers.map(
            (p) =>
              p.id === providerId
                ? {
                    ...p,

                    bookingStatus:
                      'pending',

                    booking_id:
                      data?.id ??
                      null,
                  }
                : p
          ),
      }));

      if (
        EDGE_NOTIFY_URL &&
        !EDGE_NOTIFY_URL.includes(
          'YOUR_EDGE_FUNCTION_URL'
        )
      ) {
        try {
          const notifyResult =
            await notifyEdgeFunction(
              data
            );

          if (!notifyResult.ok) {
            console.warn(
              'sendBookingRequest: immediate notify failed',
              notifyResult
            );
          } else {
            console.log(
              'sendBookingRequest: immediate notify ok',
              notifyResult
            );
          }
        } catch (err) {
          console.warn(
            'sendBookingRequest: notifyEdgeFunction threw',
            err
          );
        }
      } else {
        console.log(
          'sendBookingRequest: immediate notify skipped'
        );
      }

      return data;
    } catch (err) {
      console.error(
        'sendBookingRequest error:',
        err
      );

      throw err;
    }
  },

  // ============================================================
  // CANCEL BOOKING
  // ============================================================

  cancelBookingRequest: async (
    userId,
    providerId,
    bookingId = null
  ) => {
    if (!userId) return;

    try {
      let targetId = bookingId;

      if (!targetId && providerId) {
        const {
          data: found,
          error: lookupError,
        } = await supabase
          .from('bookings')
          .select(
            'id,status,created_at'
          )
          .eq(
            'user_id',
            userId
          )
          .eq(
            'provider_id',
            providerId
          )
          .in('status', [
            'pending',
            'created',
            'processing',
            'accepted',
          ])
          .order(
            'created_at',
            {
              ascending: false,
            }
          )
          .limit(1);

        if (lookupError) {
          console.error(
            'cancelBookingRequest lookup error:',
            lookupError
          );

          throw lookupError;
        }

        if (found?.length) {
          targetId =
            found[0].id;
        }
      }

      if (targetId) {
        const {
          error,
        } = await supabase
          .from('bookings')
          .update({
            status:
              'cancelled',
            updated_at: new Date().toISOString(),
          })
          .eq(
            'id',
            targetId
          )
          .eq(
            'user_id',
            userId
          )
          .in(
            'status',
            ['pending', 'accepted']
          );

        if (error) {
          console.error(
            'cancelBookingRequest update error:',
            error
          );

          throw error;
        }
      }

      set({
        activeBooking: null,
      });

      if (providerId) {
        set((state) => ({
          providers:
            state.providers.map(
              (p) =>
                p.id === providerId
                  ? {
                      ...p,

                      bookingStatus:
                        null,

                      booking_id:
                        null,
                    }
                  : p
            ),
        }));
      }

      get().invalidateCaches(
        userId
      );

      await Promise.all([
        get().loadProviders(
          userId,
          null,
          {
            force: true,
          }
        ),

        get().loadActiveBooking(
          userId,
          {
            force: true,
          }
        ),

        get().updateBadges(
          userId,
          {
            force: true,
          }
        ),
      ]);
    } catch (err) {
      console.error(
        'cancelBookingRequest error:',
        err
      );

      throw err;
    }
  },

  // ============================================================
  // LOAD ACTIVE CUSTOMER BOOKING
  // ============================================================

  loadActiveBooking: async (
    userId,
    { force = false } = {}
  ) => {
    if (!userId) return;

    if (
      isCacheFresh(
        'activeBooking',
        userId,
        force
      )
    ) {
      return get()
        .activeBooking;
    }

    const {
      data,
    } = await supabase
      .from('bookings')
      .select('*')
      .eq(
        'user_id',
        userId
      )
      .in('status', [
        'pending',
        'accepted',
      ])
      .order(
        'updated_at',
        {
          ascending: false,
        }
      )
      .limit(1);

    set({
      activeBooking:
        data?.[0] || null,
    });

    markFetched(
      'activeBooking',
      userId
    );
  },

  // ============================================================
  // LOAD ACTIVE PROVIDER BOOKING
  // ============================================================

  loadActiveProviderBooking: async (
    userId,
    { force = false } = {}
  ) => {
    if (!userId) return;

    if (
      isCacheFresh(
        'activeProviderBooking',
        userId,
        force
      )
    ) {
      return get()
        .activeProviderBooking;
    }

    const {
      data,
    } = await supabase
      .from('bookings')
      .select('*')
      .eq(
        'provider_id',
        userId
      )
      .eq(
        'status',
        'accepted'
      )
      .order(
        'updated_at',
        {
          ascending: false,
        }
      )
      .limit(1);

    set({
      activeProviderBooking:
        data?.[0] || null,
    });

    markFetched(
      'activeProviderBooking',
      userId
    );
  },

  // ============================================================
  // UPDATE BADGES
  // ============================================================

  updateBadges: async (
    userId,
    { force = false } = {}
  ) => {
    if (!userId) {
      return set({
        unreadCount: 0,
        requestBadge: 0,
      });
    }

    if (
      isCacheFresh(
        'badges',
        userId,
        force
      )
    ) {
      return;
    }

    const {
      data: profile,
    } = await supabase
      .from('profiles')
      .select(
        'is_provider, user_role'
      )
      .eq(
        'id',
        userId
      )
      .maybeSingle();

    const isProvider =
      profile?.is_provider ||
      profile?.user_role ===
        'artisan';

    const {
      count: unread,
    } = await supabase
      .from('chat_messages')
      .select('*', {
        count: 'exact',
        head: true,
      })
      .eq(
        'to_user',
        userId
      )
      .eq(
        'is_read',
        false
      );

    let bookingCount = 0;

    if (isProvider) {
      const {
        count,
      } = await supabase
        .from('bookings')
        .select('*', {
          count: 'exact',
          head: true,
        })
        .eq(
          'provider_id',
          userId
        )
        .in('status', [
          'pending',
          'accepted',
        ]);

      bookingCount =
        count || 0;
    } else {
      const {
        count,
      } = await supabase
        .from('bookings')
        .select('*', {
          count: 'exact',
          head: true,
        })
        .eq(
          'user_id',
          userId
        )
        .eq(
          'status',
          'accepted'
        );

      bookingCount =
        count || 0;
    }

    set({
      unreadCount:
        unread || 0,

      requestBadge:
        bookingCount,
    });

    markFetched(
      'badges',
      userId
    );
  },

  // ============================================================
  // PROVIDER ONLINE STATUS
  // ============================================================

  setProviderOnlineStatus: async (
    userId,
    isOnline
  ) => {
    if (!userId) return;

    try {
      const payload = {
        is_online: isOnline,
      };

      if (isOnline) {
        payload.last_seen =
          new Date().toISOString();
      }

      await supabase
        .from('profiles')
        .update(payload)
        .eq(
          'id',
          userId
        );

      set((state) => ({
        providers:
          state.providers.map(
            (p) =>
              p.id === userId
                ? {
                    ...p,

                    is_online:
                      isOnline,

                    last_seen:
                      payload.last_seen ||
                      p.last_seen,
                  }
                : p
          ),
      }));
    } catch (e) {
      console.warn(
        'setProviderOnlineStatus error',
        e
      );
    }
  },
}));