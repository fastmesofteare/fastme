import React, {
  useCallback,
  useEffect,
  useState,
  useRef,
  useMemo,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Linking,
  Share,
  Modal,
  ScrollView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { supabase } from '../confi/supabase';
import BookingMap from '../components/BookingMap';
import CompletionRequestModal from '../components/CompletionRequestModal';
import RatingModal from '../components/Ratingmodal';
import { useTheme } from '../context/ThemeContext';
import { stopProviderLocationTracking } from '../utils/providerLocationTracker';
import { WebView } from 'react-native-webview';
import { sendCompletionNotification } from "../services/completeNotification";
import { useProviderStore } from '../store/useProviderStore';
import {
  notifyRequestChange,
  onRequestChange,
  setRequestStatus as setCachedRequestStatus,
  getRequestsForUser,
  upsertRequests,
} from '../Sqlite/requestSqlite';

const NON_ACTIVE_STATUSES = ['cancelled', 'declined', 'completed', 'rejected', 'expired'];

const isActiveBooking = (booking) => {
  if (!booking) return false;
  const status = String(booking.status || '').toLowerCase();
  return !NON_ACTIVE_STATUSES.includes(status);
};

const isAwaitingMyConfirmation = (booking, userId) =>
  !!booking &&
  booking.status === 'pending_completion' &&
  String(booking.completed_by) !== String(userId);

const isAwaitingOtherConfirmation = (booking, userId) =>
  !!booking &&
  booking.status === 'pending_completion' &&
  String(booking.completed_by) === String(userId);

const isTerminalStatus = (status) => NON_ACTIVE_STATUSES.includes(String(status || '').toLowerCase());

export default function ReceivedRequests({ navigation }) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [currentUser, setCurrentUser] = useState(null);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processingId, setProcessingId] = useState(null);
  const [sharingLocationId, setSharingLocationId] = useState(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [ratingBooking, setRatingBooking] = useState(null);
  const [submittingRating, setSubmittingRating] = useState(false);

  const bookingsChannelRef = useRef(null);
  const autoCancelTimersRef = useRef(new Map());
  const requestsRef = useRef([]);
  const promptedRatingIdsRef = useRef(new Set());

  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

  const maybePromptRatingForCompletion = useCallback((booking) => {
    if (!booking?.id) return;
    if (String(booking.status) !== 'completed') return;
    const key = String(booking.id);
    if (promptedRatingIdsRef.current.has(key)) return;
    promptedRatingIdsRef.current.add(key);
    setRatingBooking(booking);
    setShowRatingModal(true);
  }, []);

  const incrementProviderJobsCompleted = useCallback(async (providerId) => {
    if (!providerId) return;
    try {
      const { data: providerProfile, error: fetchErr } = await supabase
        .from('profiles')
        .select('jobs_completed')
        .eq('id', providerId)
        .maybeSingle();

      if (fetchErr) throw fetchErr;

      const nextCount = (providerProfile?.jobs_completed || 0) + 1;

      const { error: updateErr } = await supabase
        .from('profiles')
        .update({ jobs_completed: nextCount })
        .eq('id', providerId);

      if (updateErr) throw updateErr;
    } catch (err) {
      console.warn('Failed to increment provider jobs_completed:', err?.message || err);
    }
  }, []);

  const [navWebViewUrl, setNavWebViewUrl] = useState(null);
  const [showNavWebView, setShowNavWebView] = useState(false);

  const upsertBookingInState = useCallback((prev, updated) => {
    if (!updated) return prev;
    const exists = prev.some((b) => String(b.id) === String(updated.id));
    if (exists) {
      return prev.map((b) => {
        if (String(b.id) === String(updated.id)) {
          return {
            ...b,
            ...updated,
            customer: updated.customer || b.customer,
            provider: updated.provider || b.provider,
          };
        }
        return b;
      });
    }
    return [updated, ...prev];
  }, []);

  const syncGlobalBadgesAndBookings = useCallback(async (userId) => {
    if (!userId) return;
    try {
      const store = useProviderStore.getState();
      await Promise.all([
        store.loadProviders(userId, null, { force: true }),
        store.loadActiveBooking(userId, { force: true }),
        store.loadActiveProviderBooking(userId, { force: true }),
        store.updateBadges(userId, { force: true }),
      ]);
    } catch (err) {
      console.warn('Failed to sync provider store state:', err);
    }
  }, []);

  const cancelBookingAfterTimeout = useCallback(async (bookingId) => {
    try {
      const { data, error: fetchError } = await supabase.from('bookings').select('status, provider_id, user_id').eq('id', bookingId).single();
      if (fetchError || !data) return;
      if (data.status !== 'pending') return;

      const { error: updateError } = await supabase.from('bookings').update({ status: 'cancelled' }).eq('id', bookingId);
      if (updateError) {
        console.error('Auto-cancel failed:', updateError);
        return;
      }

      setRequests((prev) => {
        const updated = { ...(prev.find((b) => String(b.id) === String(bookingId)) || {}), id: bookingId, status: 'cancelled' };
        return upsertBookingInState(prev, updated);
      });

      setCachedRequestStatus(bookingId, 'cancelled').catch((cacheError) =>
        console.warn('requestSqlite cache sync failed:', cacheError)
      );

      notifyRequestChange({
        id: bookingId,
        type: 'update',
        booking: { id: bookingId, status: 'cancelled', provider_id: data.provider_id, user_id: data.user_id },
      });

      if (currentUser?.id) {
        syncGlobalBadgesAndBookings(currentUser.id);
      }

      if (autoCancelTimersRef.current.has(bookingId)) {
        clearTimeout(autoCancelTimersRef.current.get(bookingId));
        autoCancelTimersRef.current.delete(bookingId);
      }
    } catch (err) {
      console.error('Error auto-cancelling booking:', err);
    }
  }, [upsertBookingInState, currentUser?.id, syncGlobalBadgesAndBookings]);

  const scheduleAutoCancelForBooking = useCallback((booking) => {
    if (!booking || booking.status !== 'pending') return;

    if (autoCancelTimersRef.current.has(booking.id)) {
      clearTimeout(autoCancelTimersRef.current.get(booking.id));
      autoCancelTimersRef.current.delete(booking.id);
    }

    const createdAt = new Date(booking.created_at);
    const now = new Date();
    const ageInMinutes = (now - createdAt) / (1000 * 60);
    const FIVE_HOURS_IN_MINUTES = 5 * 60;

    if (ageInMinutes >= FIVE_HOURS_IN_MINUTES) {
      cancelBookingAfterTimeout(booking.id);
      return;
    }

    const remainingMs = (FIVE_HOURS_IN_MINUTES - ageInMinutes) * 60 * 1000;
    const timerId = setTimeout(() => cancelBookingAfterTimeout(booking.id), remainingMs);
    autoCancelTimersRef.current.set(booking.id, timerId);
  }, [cancelBookingAfterTimeout]);

  const loadRequests = useCallback(async (userId) => {
    if (!userId) return;

    try {
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          *,
          customer:profiles!bookings_user_id_fkey(
            id,
            full_name,
            avatar_url,
            phone,
            address,
            latitude,
            longitude
          ),
          provider:profiles!bookings_provider_id_fkey(
            id,
            full_name,
            avatar_url,
            phone,
            address,
            latitude,
            longitude
          )
        `)
        .eq('provider_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        const { data: fallbackData, error: fallbackError } = await supabase
          .from('bookings')
          .select('*')
          .eq('provider_id', userId)
          .order('created_at', { ascending: false });

        if (fallbackError) {
          setRequests([]);
          return;
        }

        setRequests(fallbackData || []);
        if (upsertRequests) await upsertRequests(fallbackData || []);

        (fallbackData || []).forEach((b) => {
          if (b.status === 'pending') scheduleAutoCancelForBooking(b);
        });

        return;
      }

      setRequests(data || []);
      if (upsertRequests) await upsertRequests(data || []);

      (data || []).forEach((b) => {
        if (b.status === 'pending') scheduleAutoCancelForBooking(b);
      });
    } catch (err) {
      setRequests([]);
    }
  }, [scheduleAutoCancelForBooking]);

  useEffect(() => {
    (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user) {
          setCurrentUser(user);

          try {
            if (getRequestsForUser) {
              const cached = await getRequestsForUser(user.id);
              if (cached && cached.length) {
                setRequests(cached);
              }
            }
          } catch (cacheError) {
            console.warn('requestSqlite cache read failed:', cacheError);
          }

          await loadRequests(user.id);
        }
      } catch (err) {
        console.error('Auth error:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, [loadRequests]);

  useEffect(() => {
    if (!currentUser?.id) return;

    if (bookingsChannelRef.current) {
      supabase.removeChannel(bookingsChannelRef.current);
      bookingsChannelRef.current = null;
    }

    const channel = supabase
      .channel(`received-requests-${currentUser.id}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bookings',
          filter: `provider_id=eq.${currentUser.id}`,
        },
        async (payload) => {
          const updated = payload?.new;
          if (!updated) return;

          try {
            await setCachedRequestStatus(updated.id, updated.status, updated);
          } catch (cacheError) {
            console.warn('requestSqlite cache sync failed:', cacheError);
          }

          if (!isActiveBooking(updated) && autoCancelTimersRef.current.has(updated.id)) {
            clearTimeout(autoCancelTimersRef.current.get(updated.id));
            autoCancelTimersRef.current.delete(updated.id);
          }

          if (isTerminalStatus(updated.status)) {
            if (stopProviderLocationTracking) {
              stopProviderLocationTracking().catch((err) => console.warn('Error stopping location tracking:', err));
            }
            setShowCompletionModal(false);
            setProcessingId((prev) => (String(prev) === String(updated.id) ? null : prev));
          }

          if (updated.status === 'completed') {
            const existing = requestsRef.current.find((b) => String(b.id) === String(updated.id));
            maybePromptRatingForCompletion({ ...(existing || {}), ...updated });
          }

          syncGlobalBadgesAndBookings(currentUser.id);

          try {
            await loadRequests(currentUser.id);
          } catch (err) {
            console.warn('Failed to reload received requests after realtime update:', err);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'bookings',
          filter: `provider_id=eq.${currentUser.id}`,
        },
        () => {
          syncGlobalBadgesAndBookings(currentUser.id);
          loadRequests(currentUser.id);
        }
      )
      .subscribe((status, err) => {
        if (status !== 'SUBSCRIBED') {
          console.warn('[ReceivedRequests] bookings realtime channel status:', status, err || '');
        }
      });

    bookingsChannelRef.current = channel;

    const pollId = setInterval(() => {
      loadRequests(currentUser.id);
    }, 15000);

    return () => {
      clearInterval(pollId);
      if (bookingsChannelRef.current) {
        supabase.removeChannel(bookingsChannelRef.current);
        bookingsChannelRef.current = null;
      }
    };
  }, [currentUser?.id, loadRequests, scheduleAutoCancelForBooking, upsertBookingInState, maybePromptRatingForCompletion, syncGlobalBadgesAndBookings]);

  useEffect(() => {
    if (!currentUser?.id || !onRequestChange) return;

    const unsubscribe = onRequestChange((event) => {
      if (!event?.id) return;

      const booking = event.booking;
      const alreadyTracked = requestsRef.current.some((b) => String(b.id) === String(event.id));

      if (!alreadyTracked && booking?.provider_id != null && String(booking.provider_id) !== String(currentUser.id)) {
        return;
      }

      if (event.type === 'remove') {
        if (stopProviderLocationTracking) {
          stopProviderLocationTracking().catch((err) => console.warn('Error stopping location tracking:', err));
        }
        if (autoCancelTimersRef.current.has(event.id)) {
          clearTimeout(autoCancelTimersRef.current.get(event.id));
          autoCancelTimersRef.current.delete(event.id);
        }
        setRequests((prev) => prev.filter((existing) => String(existing.id) !== String(event.id)));
        return;
      }

      if (!booking) return;

      if (isTerminalStatus(booking.status)) {
        if (stopProviderLocationTracking) {
          stopProviderLocationTracking().catch((err) => console.warn('Error stopping location tracking:', err));
        }
        if (autoCancelTimersRef.current.has(event.id)) {
          clearTimeout(autoCancelTimersRef.current.get(event.id));
          autoCancelTimersRef.current.delete(event.id);
        }
        setShowCompletionModal(false);
        setProcessingId((prev) => (String(prev) === String(event.id) ? null : prev));
      }

      if (booking.status === 'completed') {
        maybePromptRatingForCompletion(booking);
      }

      setRequests((prev) => upsertBookingInState(prev, booking));
    });

    return () => {
      unsubscribe();
      if (stopProviderLocationTracking) {
        stopProviderLocationTracking().catch((err) => console.warn('Error stopping location tracking on unmount:', err));
      }
    };
  }, [currentUser?.id, upsertBookingInState, maybePromptRatingForCompletion]);

  const onRefresh = useCallback(async () => {
    if (!currentUser?.id) return;
    setRefreshing(true);
    await Promise.all([
      loadRequests(currentUser.id),
      syncGlobalBadgesAndBookings(currentUser.id),
    ]);
    setRefreshing(false);
  }, [currentUser?.id, loadRequests, syncGlobalBadgesAndBookings]);

  const goToHomeWithRefresh = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('Home', { refreshHome: true });
    }
  }, [navigation]);

  useEffect(() => {
    if (!currentUser?.id) return;
    const candidate = requests.filter(isActiveBooking)[0] || null;
    if (isAwaitingMyConfirmation(candidate, currentUser.id) && !showCompletionModal) {
      setShowCompletionModal(true);
    }
  }, [requests, currentUser?.id, showCompletionModal]);

  const handleStatusUpdate = async (bookingId, newStatus) => {
    if (!currentUser?.id) return;

    if (newStatus === 'accepted') {
      const store = useProviderStore.getState();
      const hasActiveSent =
        !!store.activeBooking &&
        !NON_ACTIVE_STATUSES.includes(String(store.activeBooking.status || '').toLowerCase());
      const hasOtherActiveReceived = requests.some(
        (b) => String(b.id) !== String(bookingId) && isActiveBooking(b) && b.status === 'accepted'
      );

      if (hasActiveSent || hasOtherActiveReceived) {
        Alert.alert(
          'Active Booking in Progress',
          "You cannot accept or send a booking request at the moment. Please complete your existing active request and try again."
        );
        return;
      }
    }

    setProcessingId(bookingId);
    let targetBooking = requests.find((b) => String(b.id) === String(bookingId)) || requestsRef.current.find((b) => String(b.id) === String(bookingId));
    const targetUserId = targetBooking?.user_id ?? targetBooking?.customer?.id;

    try {
      const { error } = await supabase
        .from('bookings')
        .update({ status: newStatus })
        .eq('id', bookingId);

      if (error) throw error;

      await setCachedRequestStatus(bookingId, newStatus);

      notifyRequestChange({
        id: bookingId,
        type: 'update',
        booking: {
          ...(targetBooking || {}),
          id: bookingId,
          status: newStatus,
          provider_id: currentUser.id,
          user_id: targetUserId,
        },
      });

      setRequests((prev) => prev.map((b) => (String(b.id) === String(bookingId) ? { ...b, status: newStatus } : b)));

      await syncGlobalBadgesAndBookings(currentUser.id);

      if (isTerminalStatus(newStatus)) {
        if (stopProviderLocationTracking) {
          stopProviderLocationTracking().catch((err) => console.warn('Error stopping location tracking:', err));
        }
        setShowCompletionModal(false);
      }

      if (targetUserId) {
        await sendCompletionNotification({
          receiverId: targetUserId,
          senderName: currentUser?.user_metadata?.full_name || 'Provider',
          bookingId,
          service: targetBooking?.service || 'service',
          action: newStatus === 'rejected' ? 'declined' : newStatus,
        });
      }
    } catch (err) {
      Alert.alert('Error', err?.message || 'Failed to update request.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleRequestCompletion = async (booking) => {
    if (!currentUser?.id || !booking) return;
    setProcessingId(booking.id);

    try {
      const updatePayload = {
        status: 'pending_completion',
        completed_by: currentUser.id,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('bookings')
        .update(updatePayload)
        .eq('id', booking.id);

      if (error) throw error;

      await setCachedRequestStatus(booking.id, 'pending_completion', { ...booking, ...updatePayload });

      notifyRequestChange({
        id: booking.id,
        type: 'update',
        booking: {
          ...booking,
          ...updatePayload,
          provider_id: currentUser.id,
          user_id: booking.user_id ?? booking.customer?.id ?? null,
        }
      });

      setRequests((prev) => upsertBookingInState(prev, { ...booking, ...updatePayload }));
      await syncGlobalBadgesAndBookings(currentUser.id);

      await sendCompletionNotification({
        receiverId: booking.user_id ?? booking.customer?.id,
        senderName: currentUser?.user_metadata?.full_name || booking.provider?.full_name || "Provider",
        bookingId: booking.id,
        service: booking.service || 'service',
        action: "completion_request",
      });
    } catch (err) {
      Alert.alert('Error', err?.message || 'Failed to request completion.');
    } finally {
      setProcessingId(null);
      setShowCompletionModal(false);
    }
  };

  const handleConfirmCompletion = async (booking) => {
    if (!currentUser?.id || !booking) return;
    setProcessingId(booking.id);

    try {
      const updatePayload = {
        status: 'completed',
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('bookings')
        .update(updatePayload)
        .eq('id', booking.id);

      if (error) throw error;

      await setCachedRequestStatus(booking.id, 'completed', { ...booking, ...updatePayload });

      notifyRequestChange({
        id: booking.id,
        type: 'update',
        booking: {
          ...booking,
          ...updatePayload,
          provider_id: booking.provider_id ?? currentUser.id,
          user_id: booking.user_id ?? booking.customer?.id ?? null,
        }
      });

      setRequests((prev) => upsertBookingInState(prev, { ...booking, ...updatePayload }));

      if (stopProviderLocationTracking) {
        stopProviderLocationTracking().catch((err) => console.warn('Error stopping location tracking:', err));
      }

      await syncGlobalBadgesAndBookings(currentUser.id);
      await incrementProviderJobsCompleted(booking.provider_id ?? currentUser.id);
      maybePromptRatingForCompletion({ ...booking, ...updatePayload });

      await sendCompletionNotification({
        receiverId: booking.user_id ?? booking.customer?.id,
        senderName: currentUser?.user_metadata?.full_name || booking.provider?.full_name || "Provider",
        bookingId: booking.id,
        service: booking.service || 'service',
        action: "completed",
      });
    } catch (err) {
      Alert.alert('Error', err?.message || 'Failed to confirm completion.');
    } finally {
      setProcessingId(null);
      setShowCompletionModal(false);
    }
  };

  const handleSubmitRating = async (rating, comment) => {
    const booking = ratingBooking;
    const ratedUserId = booking?.user_id ?? booking?.customer?.id ?? null;

    setSubmittingRating(true);
    try {
      if (booking?.id && ratedUserId && currentUser?.id) {
        const { data: existingRating } = await supabase
          .from("ratings")
          .select("id")
          .eq("rater_id", currentUser.id)
          .eq("rated_user_id", ratedUserId)
          .maybeSingle();

        let error;

        if (existingRating) {
          ({ error } = await supabase
            .from("ratings")
            .update({
              rating,
              comment: comment || null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existingRating.id));
        } else {
          ({ error } = await supabase
            .from("ratings")
            .insert({
              rater_id: currentUser.id,
              rated_user_id: ratedUserId,
              booking_id: booking.id,
              rating,
              comment: comment || null,
            }));
        }

        if (error) throw error;
      }
    } catch (err) {
      Alert.alert('Error', err?.message || 'Failed to submit your rating.');
    } finally {
      setSubmittingRating(false);
      setShowRatingModal(false);
      setRatingBooking(null);
      goToHomeWithRefresh();
    }
  };

  const handleSkipRating = () => {
    setShowRatingModal(false);
    setRatingBooking(null);
    goToHomeWithRefresh();
  };

  const handleDeclineCompletion = async (booking) => {
    if (!currentUser?.id || !booking) return;
    setProcessingId(booking.id);

    try {
      const updatePayload = {
        status: 'accepted',
        completed_by: null,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('bookings')
        .update(updatePayload)
        .eq('id', booking.id);

      if (error) throw error;

      await setCachedRequestStatus(booking.id, 'accepted', { ...booking, ...updatePayload });

      notifyRequestChange({
        id: booking.id,
        type: 'update',
        booking: {
          ...booking,
          ...updatePayload,
          provider_id: booking.provider_id ?? currentUser.id,
          user_id: booking.user_id ?? booking.customer?.id ?? null,
        }
      });

      setRequests((prev) => upsertBookingInState(prev, { ...booking, ...updatePayload }));
      await syncGlobalBadgesAndBookings(currentUser.id);

      await sendCompletionNotification({
        receiverId: booking.user_id ?? booking.customer?.id,
        senderName: currentUser?.user_metadata?.full_name || booking.provider?.full_name || "Provider",
        bookingId: booking.id,
        service: booking.service || 'service',
        action: "completion_declined",
      });
    } catch (err) {
      Alert.alert('Error', err?.message || 'Failed to update the booking.');
    } finally {
      setProcessingId(null);
      setShowCompletionModal(false);
    }
  };

  const getDestinationFromBooking = (booking, role) => {
    if (!booking) return null;
    let lat = null;
    let lng = null;

    if (role === 'provider') {
      lat = booking.customer?.latitude ?? booking.customer_latitude ?? booking.user_latitude ?? null;
      lng = booking.customer?.longitude ?? booking.customer_longitude ?? booking.user_longitude ?? null;
    } else {
      lat = booking.provider?.latitude ?? booking.provider_latitude ?? null;
      lng = booking.provider?.longitude ?? booking.provider_longitude ?? null;
    }

    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return null;
    }

    return { latitude: Number(lat), longitude: Number(lng) };
  };

  const openGoogleMapsDirections = async (latitude, longitude) => {
    if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
      Alert.alert('Navigation error', 'Destination coordinates are not available.');
      return;
    }

    const lat = Number(latitude);
    const lng = Number(longitude);

    const iosAppUrl = `comgooglemaps://?daddr=${lat},${lng}&directionsmode=driving`;
    const androidAppUrl = `google.navigation:q=${lat},${lng}&mode=d`;
    const webUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;

    const appUrl = Platform.OS === 'ios' ? iosAppUrl : androidAppUrl;

    try {
      await Linking.openURL(appUrl);
    } catch (err) {
      try {
        await Linking.openURL(webUrl);
      } catch (webErr) {
        setNavWebViewUrl(webUrl);
        setShowNavWebView(true);
      }
    }
  };

  const openGoogleMapsWithAddress = async (address) => {
    if (!address || String(address).trim() === '') {
      Alert.alert('Navigation error', 'Destination address is not available.');
      return;
    }

    const encoded = encodeURIComponent(address);

    const iosAppUrl = `comgooglemaps://?daddr=${encoded}&directionsmode=driving`;
    const androidAppUrl = `google.navigation:q=${encoded}&mode=d`;
    const webUrl = `https://www.google.com/maps/dir/?api=1&destination=${encoded}&travelmode=driving`;

    const appUrl = Platform.OS === 'ios' ? iosAppUrl : androidAppUrl;

    try {
      await Linking.openURL(appUrl);
    } catch (err) {
      try {
        await Linking.openURL(webUrl);
      } catch (webErr) {
        setNavWebViewUrl(webUrl);
        setShowNavWebView(true);
      }
    }
  };

  const handleShareLocation = async (booking, customerName) => {
    try {
      setSharingLocationId(booking.id);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Location permission is required to share your live location.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = position.coords;
      const mapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
      await Share.share({
        message: `Here's my current location for our booking with ${customerName || 'your customer'}: ${mapsUrl}`,
      });
    } catch (err) {
      Alert.alert('Error', 'Unable to share your location right now.');
    } finally {
      setSharingLocationId(null);
    }
  };

  const activeRequests = requests.filter(isActiveBooking);
  const highlightedBooking = activeRequests[0] || null;

  const renderEmptyState = () => (
    <View style={styles.emptyContainer}>
      <Ionicons name="mail-open-outline" size={48} color={colors.textMuted} />
      <Text style={styles.emptyText}>No received requests found</Text>
    </View>
  );

  const getStatusDisplay = (status, completedBy) => {
    if (status === 'pending_completion') {
      return 'Pending';
    }
    return status ? status.charAt(0).toUpperCase() + status.slice(1) : '';
  };

  const HistoryModal = () => (
    <Modal visible={showHistoryModal} transparent animationType="slide" onRequestClose={() => setShowHistoryModal(false)}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: colors.surface }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Request History</Text>
            <TouchableOpacity onPress={() => setShowHistoryModal(false)}>
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.reasonsList}>
            {requests.length === 0 ? (
              <Text style={[styles.historyEmptyText, { color: colors.textSecondary }]}>You don't have any requests.</Text>
            ) : (
              requests.map((item) => {
                const name = item.customer?.full_name || item.customer_name || 'Customer';
                const createdAt = item.created_at ? new Date(item.created_at).toLocaleString() : '';
                const canConfirm = item.status === 'pending_completion' && item.completed_by !== currentUser?.id;

                return (
                  <View key={item.id} style={[styles.historyItem, { borderBottomColor: colors.borderLight }]}>
                    <View style={styles.historyItemLeft}>
                      <Text style={[styles.historyItemName, { color: colors.textPrimary }]}>{name}</Text>
                      {!!createdAt && <Text style={[styles.historyItemDate, { color: colors.textSecondary }]}>{createdAt}</Text>}
                      <Text style={[styles.historyItemAddress, { color: colors.textSecondary }]} numberOfLines={1}>
                        {item.customer?.address || item.customer_address || item.address || 'No address available'}
                      </Text>
                    </View>

                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <View style={[
                        styles.historyStatusPill, 
                        item.status === 'completed' && styles.statusAccepted,
                        item.status === 'pending_completion' && styles.statusPending
                      ]}>
                        <Text style={[
                          styles.historyStatusText, 
                          { color: item.status === 'completed' ? '#15803D' : (item.status === 'pending_completion' ? '#B45309' : colors.textPrimary) }
                        ]}>
                          {getStatusDisplay(item.status, item.completed_by)}
                        </Text>
                      </View>

                      {canConfirm && (
                        <TouchableOpacity
                          style={styles.confirmInlineBtn}
                          onPress={() => handleConfirmCompletion(item)}
                          disabled={processingId === item.id}
                        >
                          {processingId === item.id ? (
                            <ActivityIndicator size="small" color="#FFF" />
                          ) : (
                            <Text style={styles.confirmInlineText}>Confirm Completion</Text>
                          )}
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
      </SafeAreaView>
    );
  }

  if (!highlightedBooking) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={goToHomeWithRefresh}>
            <Ionicons name="arrow-back" size={24} color={colors.iconDark} />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Received Requests</Text>

          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <TouchableOpacity onPress={() => setShowHistoryModal(true)} style={[styles.roundButton, { backgroundColor: colors.surface }]}>
              <Ionicons name="time-outline" size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.emergencyBtn, { backgroundColor: colors.danger }]} onPress={() => {
              Alert.alert('Emergency', 'Do you want to send an emergency alert?', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Send Alert', style: 'destructive', onPress: () => Alert.alert('Emergency Alert', 'Emergency alert Sent.') },
              ]);
            }}>
              <Ionicons name="warning" size={20} color="#FFFFFF" />
              <Text style={styles.emergencyText}>SOS</Text>
            </TouchableOpacity>
          </View>
        </View>

        <FlatList
          data={activeRequests}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => null}
          ListEmptyComponent={renderEmptyState}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        />

        <RatingModal
          visible={showRatingModal}
          onClose={handleSkipRating}
          onSubmit={handleSubmitRating}
          isSubmitting={submittingRating}
          currentRating={null}
          targetName={ratingBooking?.customer?.full_name || ratingBooking?.customer_name || 'Customer'}
        />

        <HistoryModal />
      </SafeAreaView>
    );
  }

  const customer = highlightedBooking.customer || {};
  const customerName = customer.full_name || highlightedBooking.customer_name || 'Customer';
  const isPending = highlightedBooking.status === 'pending';
  const isProcessing = processingId === highlightedBooking.id;

  if (isPending) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={goToHomeWithRefresh}>
            <Ionicons name="arrow-back" size={24} color={colors.iconDark} />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Received Requests</Text>

          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <TouchableOpacity onPress={() => setShowHistoryModal(true)} style={[styles.roundButton, { backgroundColor: colors.surface }]}>
              <Ionicons name="time-outline" size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.emergencyBtn, { backgroundColor: colors.danger }]} onPress={() => {
              Alert.alert('Emergency', 'Do you want to send an emergency alert?', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Send Alert', style: 'destructive', onPress: () => Alert.alert('Emergency Alert', 'Emergency alert Sent.') },
              ]);
            }}>
              <Ionicons name="warning" size={20} color="#FFFFFF" />
              <Text style={styles.emergencyText}>SOS</Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        >
          <View style={styles.card}>
            <View style={styles.customerRow}>
              <Image
                source={{
                  uri:
                    customer.avatar_url ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(customerName)}`,
                }}
                style={styles.avatar}
              />
              <View style={styles.customerInfo}>
                <Text style={styles.customerName}>{customerName}</Text>
                <Text style={styles.requestLabel}>{highlightedBooking.service || 'Requested Service'}</Text>
              </View>
              <View style={[styles.badge, styles.badgePending]}>
                <Text style={[styles.badgeText, styles.badgeTextPending]}>PENDING</Text>
              </View>
            </View>

            <Text style={styles.addressLabel}>
              Location: {highlightedBooking.customer_address || customer.address || highlightedBooking.address || 'Location attached to request'}
            </Text>

            <Text style={styles.descriptionText}>
              {highlightedBooking.description || 'No description provided.'}
            </Text>

            <View style={styles.actions}>
              <TouchableOpacity
                style={styles.rejectButton}
                disabled={isProcessing}
                onPress={() => handleStatusUpdate(highlightedBooking.id, 'rejected')}
              >
                {isProcessing ? (
                  <ActivityIndicator color={colors.danger} size="small" />
                ) : (
                  <Text style={styles.rejectText}>Reject</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acceptButton}
                disabled={isProcessing}
                onPress={async () => {
                  await handleStatusUpdate(highlightedBooking.id, 'accepted');
                  await onRefresh();
                }}
              >
                {isProcessing ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.acceptText}>Accept</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>

        <HistoryModal />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.mapContainer}>
        <BookingMap booking={highlightedBooking} currentRole="provider" style={styles.map} />

        <View style={styles.topLeftSafe}>
          <TouchableOpacity style={[styles.roundButton, { backgroundColor: colors.surface }]} onPress={goToHomeWithRefresh} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={styles.topRightSafe}>
          <TouchableOpacity style={[styles.roundButton, { backgroundColor: colors.surface }]} onPress={() => setShowHistoryModal(true)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="time-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={styles.rightCenterWrapper}>
          <View style={[styles.actionContainer, { backgroundColor: colors.surface, borderColor: colors.borderLight }]}>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => {
                if (customer.phone) {
                  Linking.openURL(`tel:${customer.phone}`);
                } else {
                  Alert.alert('Unavailable', 'No phone number provided for this customer.');
                }
              }}
            >
              <Ionicons name="call" size={22} color="#4CAF50" />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.borderLight }]} />

            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => navigation.navigate('Chat', { screen: 'ChatScreen', params: { with: customer.id, name: customerName } })}
            >
              <Ionicons name="chatbubble-ellipses" size={22} color={colors.primary || '#FF69B4'} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.borderLight }]} />

            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => {
                const address = highlightedBooking.customer?.address || highlightedBooking.customer_address || highlightedBooking.address || '';
                if (address && address.trim() !== '') {
                  openGoogleMapsWithAddress(address);
                } else {
                  const dest = getDestinationFromBooking(highlightedBooking, 'provider');
                  if (dest) openGoogleMapsDirections(dest.latitude, dest.longitude);
                  else Alert.alert('Navigation error', 'Destination coordinates are not available.');
                }
              }}
            >
              <Ionicons name="navigate" size={22} color="#1976D2" />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.borderLight }]} />

            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => handleShareLocation(highlightedBooking, customerName)}
              disabled={sharingLocationId === highlightedBooking.id}
            >
              {sharingLocationId === highlightedBooking.id ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : (
                <Ionicons name="share-social" size={22} color="#8B5CF6" />
              )}
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.borderLight }]} />

            <TouchableOpacity
              style={[styles.iconButton, styles.completeIconButton]}
              onPress={() => {
                if (isAwaitingOtherConfirmation(highlightedBooking, currentUser?.id)) {
                  Alert.alert('Waiting for confirmation', `We've asked ${customerName} to confirm the booking is complete.`);
                  return;
                }
                setShowCompletionModal(true);
              }}
              disabled={processingId === highlightedBooking.id}
            >
              {processingId === highlightedBooking.id ? (
                <ActivityIndicator color="#2E7D32" size="small" />
              ) : isAwaitingOtherConfirmation(highlightedBooking, currentUser?.id) ? (
                <Ionicons name="time-outline" size={24} color="#B45309" />
              ) : (
                <Ionicons name="checkmark-circle" size={24} color="#2E7D32" />
              )}
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.borderLight }]} />

            <TouchableOpacity
              style={[styles.iconButton, styles.cancelIconButton]}
              onPress={() => {
                Alert.alert('Cancel request', 'Are you sure you want to cancel this request?', [
                  { text: 'No', style: 'cancel' },
                  {
                    text: 'Yes, cancel',
                    style: 'destructive',
                    onPress: () => handleStatusUpdate(highlightedBooking.id, 'cancelled'),
                  },
                ]);
              }}
              disabled={processingId === highlightedBooking.id}
            >
              {processingId === highlightedBooking.id ? (
                <ActivityIndicator color="#FF3B30" size="small" />
              ) : (
                <Ionicons name="close-circle" size={24} color="#FF3B30" />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <CompletionRequestModal
        visible={showCompletionModal}
        providerName={customerName}
        avatarUrl={customer.avatar_url}
        service={highlightedBooking.service}
        colors={colors}
        processing={processingId === highlightedBooking.id}
        mode={isAwaitingMyConfirmation(highlightedBooking, currentUser?.id) ? 'confirm' : 'request'}
        onComplete={() =>
          isAwaitingMyConfirmation(highlightedBooking, currentUser?.id)
            ? handleConfirmCompletion(highlightedBooking)
            : handleRequestCompletion(highlightedBooking)
        }
        onNotComplete={() =>
          isAwaitingMyConfirmation(highlightedBooking, currentUser?.id)
            ? handleDeclineCompletion(highlightedBooking)
            : setShowCompletionModal(false)
        }
      />

      <RatingModal
        visible={showRatingModal}
        onClose={handleSkipRating}
        onSubmit={handleSubmitRating}
        isSubmitting={submittingRating}
        currentRating={null}
        targetName={ratingBooking?.customer?.full_name || ratingBooking?.customer_name || 'Customer'}
      />

      <HistoryModal />

      <Modal visible={showNavWebView} animationType="slide" onRequestClose={() => setShowNavWebView(false)}>
        <View style={{ flex: 1 }}>
          <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.borderLight }}>
            <TouchableOpacity onPress={() => setShowNavWebView(false)} style={{ padding: 8 }}>
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
            <Text numberOfLines={1} style={{ marginLeft: 8, fontWeight: '700', color: colors.textPrimary }}>Google Maps Directions</Text>

            <View style={{ flex: 1 }} />

            <TouchableOpacity onPress={async () => {
              if (navWebViewUrl) {
                try {
                  await Linking.openURL(navWebViewUrl);
                } catch (err) {
                  Alert.alert('Error', 'Unable to open external browser.');
                }
              }
            }} style={{ padding: 8 }}>
              <Ionicons name="open-outline" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {navWebViewUrl ? (
            <WebView
              source={{ uri: navWebViewUrl }}
              style={{ flex: 1 }}
              startInLoadingState
              allowsBackForwardNavigationGestures
              onError={(syntheticEvent) => {
                const { nativeEvent } = syntheticEvent;
                console.warn('WebView error: ', nativeEvent);
                Alert.alert('Navigation error', 'Unable to load directions page.');
                setShowNavWebView(false);
              }}
            />
          ) : (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
              <Text style={{ color: colors.textSecondary }}>No directions URL available.</Text>
            </View>
          )}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingVertical: 14,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
    },
    headerTitle: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
    listContent: { padding: 16, flexGrow: 1 },
    emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 60 },
    emptyText: { marginTop: 12, fontSize: 15, color: colors.textMuted },
    card: {
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 16,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: colors.borderLight,
    },
    customerRow: { flexDirection: 'row', alignItems: 'center' },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceSecondary },
    customerInfo: { flex: 1, marginLeft: 12 },
    customerName: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
    requestLabel: { fontSize: 13, color: colors.textSecondary },
    badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    badgePending: { backgroundColor: isDark ? '#3A2D12' : '#FEF3C7' },
    badgeAccepted: { backgroundColor: isDark ? '#12321F' : '#DCFCE7' },
    badgeCancelled: { backgroundColor: isDark ? '#3A1717' : '#FEE2E2' },
    badgeText: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
    badgeTextPending: { color: colors.warning },
    badgeTextAccepted: { color: colors.success },
    badgeTextCancelled: { color: colors.danger },
    addressLabel: { marginTop: 8, fontSize: 12, fontWeight: '600', color: colors.textSecondary },
    descriptionText: { marginTop: 4, fontSize: 13, color: colors.text },
    historyNote: { marginTop: 12, fontSize: 12, color: colors.textMuted, fontStyle: 'italic' },
    actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
    rejectButton: {
      flex: 1,
      height: 40,
      borderRadius: 10,
      backgroundColor: isDark ? '#351919' : '#FEF2F2',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? '#5A2525' : 'transparent',
    },
    rejectText: { color: colors.danger, fontWeight: '700' },
    acceptButton: {
      flex: 1,
      height: 40,
      borderRadius: 10,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    acceptText: { color: colors.textInverse, fontWeight: '700' },
    emergencyBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 20,
    },
    emergencyText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    mapContainer: { flex: 1, position: 'relative' },
    map: { flex: 1 },
    topLeftSafe: { position: 'absolute', left: 16, top: 16, zIndex: 10 },
    topRightSafe: { position: 'absolute', right: 16, top: 16, zIndex: 10 },
    roundButton: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', elevation: 4 },
    rightCenterWrapper: {
      position: 'absolute',
      right: 16,
      top: 60,
      bottom: 0,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 10,
    },
    actionContainer: {
      paddingVertical: 8,
      paddingHorizontal: 6,
      borderRadius: 30,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 8,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 6,
    },
    iconButton: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
    completeIconButton: { backgroundColor: 'rgba(46, 125, 50, 0.08)' },
    cancelIconButton: { backgroundColor: 'rgba(255, 59, 48, 0.08)' },
    divider: { width: 28, height: 1, marginVertical: 4 },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
    modalContent: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingVertical: 20, maxHeight: '80%' },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    modalTitle: { fontSize: 18, fontWeight: '700' },
    reasonsList: { maxHeight: 400 },
    historyEmptyText: { textAlign: 'center', fontSize: 14, paddingVertical: 40 },
    historyItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1 },
    historyItemLeft: { flex: 1, paddingRight: 12 },
    historyItemName: { fontSize: 15, fontWeight: '700' },
    historyItemDate: { fontSize: 12, marginTop: 2 },
    historyItemAddress: { fontSize: 13, marginTop: 4 },
    historyStatusPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: isDark ? '#2D3748' : '#E6E6E6', backgroundColor: isDark ? '#1A202C' : '#F3F6F7' },
    statusAccepted: { borderColor: isDark ? '#14532D' : '#D0F0D9', backgroundColor: isDark ? '#064E3B' : '#E9FBEE' },
    statusPending: { borderColor: isDark ? '#78350F' : '#FEF3C7', backgroundColor: isDark ? '#451A03' : '#FFFBEB' },
    historyStatusText: { fontWeight: '700', fontSize: 12 },
    confirmInlineBtn: { backgroundColor: '#2E7D32', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
    confirmInlineText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  });