import { supabase } from '../confi/supabase';
import {
  getRequestsForUser,
  upsertRequests,
  setRequestStatus,
  notifyRequestChange,
  onRequestChange,
} from '../Sqlite/requestSqlite';

/**
 * Normalizes DB booking object into standard UI representation.
 */
export const normalizeBooking = (b) => {
  if (!b) return null;
  const rawProvider = Array.isArray(b.provider) ? b.provider[0] : b.provider;
  const rawCustomer = Array.isArray(b.customer) ? b.customer[0] : b.customer;

  return {
    ...b,
    id: String(b.id),
    status: b.status,
    service: b.service || 'General Service',
    description: b.description || b.message || '',
    user_id: b.user_id,
    provider_id: b.provider_id,
    customer_name: b.customer_name || rawCustomer?.full_name || 'Customer',
    customer_phone: b.customer_phone || rawCustomer?.phone || '',
    customer_lat: b.customer_lat ?? b.user_latitude ?? b.customer_latitude ?? null,
    customer_lng: b.customer_lng ?? b.user_longitude ?? b.customer_longitude ?? null,
    customer_address: b.customer_address || b.user_address || '',
    provider_name: rawProvider?.full_name || b.provider_name || 'Provider',
    provider_phone: rawProvider?.phone || b.provider_phone || '',
    provider_avatar: rawProvider?.avatar_url || b.provider_avatar || null,
    provider_lat: rawProvider?.latitude ?? b.provider_latitude ?? null,
    provider_lng: rawProvider?.longitude ?? b.provider_longitude ?? null,
    provider_address: rawProvider?.address || b.provider_address || '',
    created_at: b.created_at || new Date().toISOString(),
    updated_at: b.updated_at || new Date().toISOString(),
  };
};

/**
 * Fetch initial requests from Supabase joined with customer & provider profiles.
 * Falls back gracefully to local SQLite.
 */
export const loadRequests = async (userId, role) => {
  if (!userId) return [];
  try {
    const isCustomer = role === 'customer';
    const filterField = isCustomer ? 'user_id' : 'provider_id';

    const { data, error } = await supabase
      .from('bookings')
      .select(`
        *,
        provider:profiles!bookings_provider_id_fkey(id, full_name, phone, avatar_url, latitude, longitude, address),
        customer:profiles!bookings_user_id_fkey(id, full_name, phone, avatar_url, latitude, longitude, address)
      `)
      .eq(filterField, userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Supabase loadRequests error, using SQLite cache:', error);
      const local = await getRequestsForUser(userId);
      return local.map(normalizeBooking);
    }

    const normalized = (data || []).map(normalizeBooking);
    await upsertRequests(normalized);
    return normalized;
  } catch (err) {
    console.error('loadRequests failed:', err);
    const local = await getRequestsForUser(userId);
    return local.map(normalizeBooking);
  }
};

/**
 * Creates ONE Realtime subscription for requests and keeps SQLite synced.
 */
export const subscribeToBookings = (userId, role, callback) => {
  if (!userId) return () => {};

  const isCustomer = role === 'customer';
  const filter = isCustomer ? `user_id=eq.${userId}` : `provider_id=eq.${userId}`;

  const channel = supabase
    .channel(`realtime_bookings_${role}_${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'bookings',
        filter,
      },
      async (payload) => {
        const { eventType, new: newRecord, old: oldRecord } = payload;

        if (eventType === 'INSERT') {
          const { data } = await supabase
            .from('bookings')
            .select(`
              *,
              provider:profiles!bookings_provider_id_fkey(id, full_name, phone, avatar_url, latitude, longitude, address),
              customer:profiles!bookings_user_id_fkey(id, full_name, phone, avatar_url, latitude, longitude, address)
            `)
            .eq('id', newRecord.id)
            .maybeSingle();

          const booking = normalizeBooking(data || newRecord);
          await upsertRequests([booking]);
          callback({ type: 'INSERT', booking });
          notifyRequestChange({ type: 'INSERT', booking });
        } else if (eventType === 'UPDATE') {
          const booking = normalizeBooking(newRecord);
          const terminalStatuses = ['completed', 'cancelled', 'declined', 'rejected', 'not_completed'];

          if (terminalStatuses.includes(booking.status)) {
            await setRequestStatus(booking.id, booking.status, booking);
            callback({ type: 'REMOVE', bookingId: booking.id, booking });
            notifyRequestChange({ type: 'REMOVE', bookingId: booking.id, booking });
          } else {
            await setRequestStatus(booking.id, booking.status, booking);
            callback({ type: 'UPDATE', booking });
            notifyRequestChange({ type: 'UPDATE', booking });
          }
        } else if (eventType === 'DELETE') {
          const bookingId = String(oldRecord.id);
          await setRequestStatus(bookingId, 'deleted');
          callback({ type: 'REMOVE', bookingId });
          notifyRequestChange({ type: 'REMOVE', bookingId });
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
};

/**
 * Centralized SQLite Listener sync across components.
 */
export const syncSQLite = (callback) => {
  return onRequestChange((data) => {
    if (callback) callback(data);
  });
};

/**
 * Reusable optimistic status update function with Supabase + SQLite fallback.
 */
export const updateBookingStatus = async ({
  bookingId,
  newStatus,
  currentBookings = [],
  setBookings,
  additionalPayload = {},
}) => {
  const previousBookings = [...currentBookings];
  const targetBooking = previousBookings.find((b) => String(b.id) === String(bookingId));

  if (!targetBooking) return { success: false, error: 'Booking not found' };

  const updatedBooking = {
    ...targetBooking,
    ...additionalPayload,
    status: newStatus,
    updated_at: new Date().toISOString(),
  };

  const terminalStatuses = ['completed', 'cancelled', 'declined', 'rejected', 'not_completed'];
  const isTerminal = terminalStatuses.includes(newStatus);

  // Optimistic UI Update
  if (setBookings) {
    if (isTerminal && newStatus !== 'pending_completion') {
      setBookings((prev) => prev.filter((b) => String(b.id) !== String(bookingId)));
    } else {
      setBookings((prev) =>
        prev.map((b) => (String(b.id) === String(bookingId) ? updatedBooking : b))
      );
    }
  }

  try {
    await setRequestStatus(bookingId, newStatus, updatedBooking);

    const { data, error } = await supabase
      .from('bookings')
      .update({
        status: newStatus,
        ...additionalPayload,
        updated_at: new Date().toISOString(),
      })
      .eq('id', bookingId)
      .select()
      .maybeSingle();

    if (error) throw error;

    const finalBooking = normalizeBooking(data || updatedBooking);
    notifyRequestChange({
      type: isTerminal ? 'REMOVE' : 'UPDATE',
      bookingId,
      booking: finalBooking,
    });

    return { success: true, booking: finalBooking };
  } catch (err) {
    console.error(`Failed to update booking to ${newStatus}:`, err);
    // Rollback on Failure
    if (setBookings) {
      setBookings(previousBookings);
    }
    if (targetBooking) {
      await setRequestStatus(bookingId, targetBooking.status, targetBooking);
    }
    return { success: false, error: err };
  }
};