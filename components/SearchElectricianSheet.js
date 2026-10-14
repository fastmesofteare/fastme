// components/SearchElectricianSheet.js
import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Easing,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { supabase } from '../confi/supabase';
import { useProviderStore } from '../store/useProviderStore';
import CancelBookingRequestModal from './CancelBookingRequestModal';

const SEARCH_DURATION_MS = 30000;
const POLL_INTERVAL_MS = 3000;

const makeGroupId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

export default function SearchElectricianSheet({
  visible,
  candidates = [],
  userId,
  location,
  locationAddress,
  description,
  profession = 'Electrician',
  sendBookingRequest,
  cancelBookingRequest,
  onAccepted,
  onCancel,
}) {
  const [phase, setPhase] = useState('broadcasting'); // 'broadcasting' | 'found' | 'exhausted'
  const [acceptedProvider, setAcceptedProvider] = useState(null);
  const [timeLeft, setTimeLeft] = useState(30);

  // Cancel Confirmation Modal State
  const [cancelModalVisible, setCancelModalVisible] = useState(false);

  const mountedRef = useRef(true);
  const createdBookingsRef = useRef([]); // Stores all { providerId, bookingId, provider } sent to providers
  const isResolvedRef = useRef(false);
  const channelsRef = useRef([]);
  const rejectedIdsRef = useRef(new Set()); // bookingIds a provider rejected/declined
  const broadcastReadyRef = useRef(false); // true once every request has been sent

  const countdownIntervalRef = useRef(null);
  const pollIntervalRef = useRef(null);
  const progressAnimationRef = useRef(null);

  const progressAnim = useRef(new Animated.Value(0)).current;
  const successScaleAnim = useRef(new Animated.Value(0.6)).current;

  // Keep references to latest props
  const latestRef = useRef({});
  latestRef.current = {
    userId,
    location,
    locationAddress,
    description,
    sendBookingRequest,
    cancelBookingRequest,
    onAccepted,
    onCancel,
  };

  const clearTimersAndChannels = useCallback(() => {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    if (progressAnimationRef.current) {
      progressAnimationRef.current.stop();
      progressAnimationRef.current = null;
    }
    channelsRef.current.forEach((ch) => {
      supabase.removeChannel(ch).catch(() => {});
    });
    channelsRef.current = [];
  }, []);

  // CANCEL SENT REQUESTS
  const cancelAllSentRequests = useCallback(
    async (excludeBookingId = null, sendSearchPush = false) => {
      const { userId: uid, cancelBookingRequest: cancelFn } = latestRef.current;
      if (!uid) return;

      const toCancel = createdBookingsRef.current.filter(
        (b) => b?.bookingId && b.bookingId !== excludeBookingId
      );

      toCancel.forEach((item) => {
        // 1. Invoke Edge Function for push notifications in the background
        if (sendSearchPush) {
          supabase.functions
            .invoke('cancel-booking-request', {
              body: {
                booking_id: item.bookingId,
                user_id: uid,
                reason: 'search_cancelled',
              },
            })
            .catch(() => {});
        }

        // 2. Local database/store cancellation
        if (typeof cancelFn === 'function') {
          cancelFn(uid, item.providerId, item.bookingId).catch(() => {});
        }
      });

      createdBookingsRef.current = excludeBookingId
        ? createdBookingsRef.current.filter((b) => b.bookingId === excludeBookingId)
        : [];
    },
    []
  );

  // WHEN ONE PROVIDER ACCEPTS -> Close & cancel for everyone else
  const handleProviderAccepted = useCallback(
    async (provider, booking) => {
      if (isResolvedRef.current) return;
      isResolvedRef.current = true;

      clearTimersAndChannels();
      setAcceptedProvider(provider);
      setPhase('found');

      // Cancel all other broadcast requests immediately without push
      cancelAllSentRequests(booking.id, false);

      Animated.spring(successScaleAnim, {
        toValue: 1,
        friction: 6,
        tension: 80,
        useNativeDriver: true,
      }).start();

      setTimeout(() => {
        if (!mountedRef.current) return;
        const { onAccepted: acceptedCb } = latestRef.current;
        if (typeof acceptedCb === 'function') {
          acceptedCb({ provider, booking });
        }
      }, 1000);
    },
    [cancelAllSentRequests, clearTimersAndChannels, successScaleAnim]
  );

  // WHEN A PROVIDER REJECTS -> if everyone has now rejected, stop searching
  const handleProviderDeclined = useCallback(
    async (bookingId) => {
      if (isResolvedRef.current) return;
      if (bookingId) rejectedIdsRef.current.add(bookingId);

      if (!broadcastReadyRef.current) return;

      const sent = createdBookingsRef.current;
      const allDeclined =
        sent.length > 0 && sent.every((b) => rejectedIdsRef.current.has(b.bookingId));

      if (!allDeclined) return;

      isResolvedRef.current = true;
      clearTimersAndChannels();
      cancelAllSentRequests(null, false);
      if (mountedRef.current) setPhase('exhausted');
    },
    [cancelAllSentRequests, clearTimersAndChannels]
  );

  // START BROADCASTING TO ALL AVAILABLE ARTISANS
  const broadcastToAll = useCallback(async () => {
    const {
      userId: uid,
      location: loc,
      locationAddress: addr,
      description: desc,
      sendBookingRequest: sendFn,
    } = latestRef.current;

    if (
      !uid ||
      !Array.isArray(candidates) ||
      candidates.length === 0 ||
      typeof sendFn !== 'function'
    ) {
      setPhase('exhausted');
      return;
    }

    setPhase('broadcasting');
    setTimeLeft(30);
    progressAnim.setValue(0);
    isResolvedRef.current = false;
    createdBookingsRef.current = [];
    rejectedIdsRef.current = new Set();
    broadcastReadyRef.current = false;

    const groupId = makeGroupId();

    const promises = candidates.map(async (provider) => {
      try {
        const result = await sendFn(uid, provider.id, loc, addr, desc, profession);
        const booking = result?.booking || result?.data || result;
        if (booking?.id) {
          try {
            await supabase
              .from('bookings')
              .update({ request_group_id: groupId })
              .eq('id', booking.id);
          } catch (e) {
            console.warn('Failed to tag booking with request_group_id', e);
          }

          createdBookingsRef.current.push({
            providerId: provider.id,
            bookingId: booking.id,
            provider,
          });

          // Subscribe Realtime to this booking
          const channel = supabase
            .channel(`electrician-search-${booking.id}-${Date.now()}`)
            .on(
              'postgres_changes',
              {
                event: 'UPDATE',
                schema: 'public',
                table: 'bookings',
                filter: `id=eq.${booking.id}`,
              },
              (payload) => {
                const status = payload?.new?.status;
                if (status === 'accepted') {
                  handleProviderAccepted(provider, payload.new);
                } else if (['rejected', 'declined', 'cancelled'].includes(status)) {
                  handleProviderDeclined(booking.id);
                }
              }
            )
            .subscribe();

          channelsRef.current.push(channel);
        }
      } catch (err) {
        console.warn(`Failed to dispatch request to provider: ${provider.id}`, err);
      }
    });

    await Promise.all(promises);

    if (createdBookingsRef.current.length === 0) {
      setPhase('exhausted');
      return;
    }

    broadcastReadyRef.current = true;
    handleProviderDeclined(null);

    // Countdown Timer & Progress Bar
    let remaining = 30;
    countdownIntervalRef.current = setInterval(() => {
      remaining -= 1;
      if (mountedRef.current) setTimeLeft(Math.max(remaining, 0));
      if (remaining <= 0) {
        clearInterval(countdownIntervalRef.current);
      }
    }, 1000);

    progressAnimationRef.current = Animated.timing(progressAnim, {
      toValue: 1,
      duration: SEARCH_DURATION_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });

    progressAnimationRef.current.start(async ({ finished }) => {
      if (finished && mountedRef.current && !isResolvedRef.current) {
        isResolvedRef.current = true;
        clearTimersAndChannels();
        cancelAllSentRequests(null, false);
        setPhase('exhausted');
      }
    });

    // Fallback Polling
    pollIntervalRef.current = setInterval(async () => {
      if (!mountedRef.current || isResolvedRef.current) return;
      const bookingIds = createdBookingsRef.current.map((b) => b.bookingId);
      if (bookingIds.length === 0) return;

      const { data } = await supabase
        .from('bookings')
        .select('id, status')
        .in('id', bookingIds);

      const accepted = (data || []).find((b) => b.status === 'accepted');
      if (accepted) {
        const item = createdBookingsRef.current.find((b) => b.bookingId === accepted.id);
        if (item) {
          handleProviderAccepted(item.provider, accepted);
          return;
        }
      }

      (data || []).forEach((b) => {
        if (['rejected', 'declined', 'cancelled'].includes(b.status)) {
          rejectedIdsRef.current.add(b.id);
        }
      });
      handleProviderDeclined(null);
    }, POLL_INTERVAL_MS);
  }, [
    candidates,
    cancelAllSentRequests,
    clearTimersAndChannels,
    handleProviderAccepted,
    handleProviderDeclined,
    profession,
    progressAnim,
  ]);

  useEffect(() => {
    if (visible) {
      broadcastToAll();
    } else {
      clearTimersAndChannels();
    }
  }, [visible, broadcastToAll, clearTimersAndChannels]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimersAndChannels();
    };
  }, [clearTimersAndChannels]);

  // INSTANT CANCEL EXECUTION WITH LOCAL CACHE UPDATES (0ms DELAY)
  const executeUserCancel = useCallback(async () => {
    isResolvedRef.current = true;

    // 1. Instantly stop timers & dismiss modal
    clearTimersAndChannels();
    setCancelModalVisible(false);

    // 2. Optimistically clear active store items
    const cancelledProviderIds = new Set(
      createdBookingsRef.current.map((b) => b.providerId)
    );
    const currentList = useProviderStore.getState().providers || [];
    const updatedList = currentList.map((p) =>
      cancelledProviderIds.has(p.id)
        ? { ...p, bookingStatus: 'cancelled', booking_id: null }
        : p
    );
    useProviderStore.setState({ providers: updatedList, activeBooking: null });

    // 3. Immediately dismiss parent sheet
    const { onCancel: cancelCb } = latestRef.current;
    if (typeof cancelCb === 'function') {
      cancelCb();
    }

    // 4. Fire edge notifications in background (fire-and-forget)
    cancelAllSentRequests(null, true);
  }, [cancelAllSentRequests, clearTimersAndChannels]);

  // Trigger Confirmation Modal on button press
  const handleCancelPress = useCallback(() => {
    setCancelModalVisible(true);
  }, []);

  // AUTO-CLOSE once nobody accepted (all rejected or timed out)
  useEffect(() => {
    if (!visible || phase !== 'exhausted') return undefined;

    const timer = setTimeout(() => {
      if (mountedRef.current) executeUserCancel();
    }, 3000);

    return () => clearTimeout(timer);
  }, [visible, phase, executeUserCancel]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        onRequestClose={handleCancelPress}
      >
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            {phase === 'broadcasting' && (
              <>
                <View style={styles.headerRow}>
                  <Text style={styles.headerEmoji}>⚡</Text>
                  <Text style={styles.headerTitle}>Searching for {profession}...</Text>
                </View>

                <Text style={styles.statusMessage}>
                  Sending request to {candidates.length} available {profession.toLowerCase()}(s) in your area...
                </Text>

                <View style={styles.progressTrack}>
                  <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
                </View>

                <View style={styles.animationArea}>
                  <ActivityIndicator size="large" color="#FF1493" />
                  <Text style={styles.waitingText}>
                    Waiting for the first available provider to accept.
                  </Text>
                </View>

                <Text style={styles.timeRemaining}>
                  Time remaining: <Text style={styles.timeValue}>{timeLeft}s</Text>
                </Text>

                <TouchableOpacity style={styles.cancelBtn} onPress={handleCancelPress}>
                  <Text style={styles.cancelBtnText}>Cancel Search</Text>
                </TouchableOpacity>
              </>
            )}

            {phase === 'found' && (
              <View style={styles.centerBlock}>
                <Animated.View
                  style={[
                    styles.successCircle,
                    { transform: [{ scale: successScaleAnim }] },
                  ]}
                >
                  <Icon name="check" size={44} color="#10B981" />
                </Animated.View>
                <Text style={styles.successTitle}>{profession} Found!</Text>
                <Text style={styles.successSubtitle}>
                  {acceptedProvider?.full_name || 'An artisan'} accepted your request.
                </Text>
              </View>
            )}

            {phase === 'exhausted' && (
              <View style={styles.centerBlock}>
                <Text style={styles.exhaustedEmoji}>😔</Text>
                <Text style={styles.exhaustedTitle}>No {profession} Accepted</Text>
                <Text style={styles.exhaustedSubtitle}>
                  None of the artisans nearby were able to accept at this moment. All requests have been cancelled.
                </Text>
                <TouchableOpacity style={styles.okayBtn} onPress={executeUserCancel}>
                  <Text style={styles.okayBtnText}>Okay</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Confirmation Modal */}
      <CancelBookingRequestModal
        visible={cancelModalVisible}
        booking={{ provider_name: `these ${profession}s` }}
        isSearchCancellation={true}
        loading={false}
        onCancel={() => setCancelModalVisible(false)}
        onConfirm={executeUserCancel}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 36,
    minHeight: 330,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  headerEmoji: {
    fontSize: 22,
    marginRight: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  statusMessage: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 16,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F1F5F9',
    overflow: 'hidden',
    marginBottom: 20,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#FF1493',
  },
  animationArea: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  waitingText: {
    fontSize: 14,
    color: '#475569',
    textAlign: 'center',
    marginTop: 14,
    paddingHorizontal: 16,
  },
  timeRemaining: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 16,
  },
  timeValue: {
    fontWeight: '800',
    color: '#0F172A',
  },
  cancelBtn: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: '#0F172A',
    fontWeight: '700',
    fontSize: 14,
  },
  centerBlock: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  successCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 6,
  },
  successSubtitle: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
  },
  exhaustedEmoji: {
    fontSize: 42,
    marginBottom: 12,
  },
  exhaustedTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 8,
  },
  exhaustedSubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 18,
  },
  okayBtn: {
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    width: '100%',
  },
  okayBtnText: {
    color: '#0F172A',
    fontWeight: '700',
  },
});