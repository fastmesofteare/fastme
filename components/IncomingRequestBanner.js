import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  InteractionManager,
  AppState,
  Animated,
  Easing,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';

import { supabase } from '../confi/supabase';
import { useProviderStore } from '../store/useProviderStore';

const POLL_INTERVAL_MS = 15000;
const SEARCH_DURATION_MS = 25000;

export default function IncomingRequestBanner({ currentUserId, navigation, onAccepted, onRejected }) {
  const [incomingRequest, setIncomingRequest] = useState(null);
  const [processing, setProcessing] = useState(false);

  const channelRef = useRef(null);
  const pollRef = useRef(null);
  const progressAnimationRef = useRef(null);
  const progressAnim = useRef(new Animated.Value(0)).current;

  const acceptBookingRequest = useProviderStore((state) => state.acceptBookingRequest);
  const rejectBookingRequest = useProviderStore((state) => state.rejectBookingRequest);

  const calculateRemainingMs = (expiresAt) => {
    if (!expiresAt) return 0;
    const diffMs = new Date(expiresAt).getTime() - Date.now();
    return Math.max(0, diffMs);
  };

  const handleExpiredState = useCallback(async (bookingId) => {
    try {
      await supabase
        .from('bookings')
        .update({ status: 'expired', updated_at: new Date().toISOString() })
        .eq('id', bookingId)
        .eq('status', 'pending');
    } catch (_) {}
    setIncomingRequest(null);
  }, []);

  const stopProgressAnimation = useCallback(() => {
    if (progressAnimationRef.current) {
      progressAnimationRef.current.stop();
      progressAnimationRef.current = null;
    }
  }, []);

  // Controls the animated progress line based on expires_at
  useEffect(() => {
    stopProgressAnimation();
    progressAnim.setValue(0);

    if (!incomingRequest?.expires_at) {
      return;
    }

    const remainingMs = calculateRemainingMs(incomingRequest.expires_at);

    if (remainingMs <= 0) {
      handleExpiredState(incomingRequest.id);
      return;
    }

    // Set starting ratio if the banner mounts partway through the 25 seconds
    const elapsedRatio = Math.max(0, Math.min(1, 1 - (remainingMs / SEARCH_DURATION_MS)));
    progressAnim.setValue(elapsedRatio);

    progressAnimationRef.current = Animated.timing(progressAnim, {
      toValue: 1,
      duration: remainingMs,
      easing: Easing.linear,
      useNativeDriver: false,
    });

    progressAnimationRef.current.start(({ finished }) => {
      if (finished) {
        handleExpiredState(incomingRequest.id);
      }
    });

    return () => {
      stopProgressAnimation();
    };
  }, [incomingRequest, handleExpiredState, stopProgressAnimation, progressAnim]);

  const fetchPendingRequest = useCallback(async (userId) => {
    if (!userId) return;
    try {
      const { data, error } = await supabase
        .from('bookings')
        .select('*')
        .eq('provider_id', userId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1);

      if (error) {
        console.error('[IncomingRequestBanner] fetch error:', error);
        return;
      }

      const activeReq = data?.[0] || null;
      if (activeReq) {
        const remainingMs = calculateRemainingMs(activeReq.expires_at);
        if (remainingMs <= 0) {
          await supabase
            .from('bookings')
            .update({ status: 'expired', updated_at: new Date().toISOString() })
            .eq('id', activeReq.id)
            .eq('status', 'pending');
          setIncomingRequest(null);
          return;
        }
      }

      setIncomingRequest(activeReq);
    } catch (err) {
      console.error('[IncomingRequestBanner] fetch threw:', err);
    }
  }, []);

  useEffect(() => {
    if (!currentUserId) return;
    fetchPendingRequest(currentUserId);
  }, [currentUserId, fetchPendingRequest]);

  useEffect(() => {
    if (!currentUserId) return;

    pollRef.current = setInterval(() => {
      fetchPendingRequest(currentUserId);
    }, POLL_INTERVAL_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        fetchPendingRequest(currentUserId);
      }
    });

    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      appStateSub?.remove?.();
    };
  }, [currentUserId, fetchPendingRequest]);

  useEffect(() => {
    if (!currentUserId) return;

    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    channelRef.current = supabase
      .channel(`incoming-request-banner-${currentUserId}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'bookings',
          filter: `provider_id=eq.${currentUserId}`,
        },
        (payload) => {
          const booking = payload?.new;
          if (!booking || booking.status !== 'pending') return;

          InteractionManager.runAfterInteractions(() => {
            const remaining = calculateRemainingMs(booking.expires_at);
            if (remaining > 0) {
              setIncomingRequest(booking);
            }
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bookings',
          filter: `provider_id=eq.${currentUserId}`,
        },
        (payload) => {
          const updated = payload?.new;
          if (!updated) return;

          InteractionManager.runAfterInteractions(() => {
            setIncomingRequest((prev) => {
              if (prev && prev.id === updated.id && updated.status !== 'pending') {
                return null;
              }
              return prev;
            });
          });
        }
      )
      .subscribe();

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [currentUserId]);

  const handleAccept = async () => {
    if (!currentUserId || !incomingRequest) return;

    const remainingMs = calculateRemainingMs(incomingRequest.expires_at);
    if (remainingMs <= 0) {
      Alert.alert('Request Expired', 'This booking request has expired and can no longer be accepted.');
      await handleExpiredState(incomingRequest.id);
      return;
    }

    setProcessing(true);
    try {
      if (typeof acceptBookingRequest === 'function') {
        await acceptBookingRequest(incomingRequest.id, currentUserId);
      } else {
        await supabase
          .from('bookings')
          .update({ status: 'accepted', updated_at: new Date().toISOString() })
          .eq('id', incomingRequest.id);
      }

      onAccepted?.();
      setIncomingRequest(null);

      // Navigate provider to ReceivedRequests screen
      if (navigation?.navigate) {
        navigation.navigate('ReceivedRequests');
      }
    } catch (err) {
      console.error('[IncomingRequestBanner] accept error:', err);
      Alert.alert('Error', err?.message || 'Failed to accept request');
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!currentUserId || !incomingRequest) return;
    setProcessing(true);
    try {
      if (typeof rejectBookingRequest === 'function') {
        await rejectBookingRequest(incomingRequest.id, currentUserId);
      } else {
        await supabase
          .from('bookings')
          .update({ status: 'rejected', updated_at: new Date().toISOString() })
          .eq('id', incomingRequest.id);
      }

      onRejected?.();
      setIncomingRequest(null);
    } catch (err) {
      console.error('[IncomingRequestBanner] reject error:', err);
      Alert.alert('Error', err?.message || 'Failed to reject request');
    } finally {
      setProcessing(false);
    }
  };

  if (!incomingRequest) return null;

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.banner}>
      <View style={styles.infoRow}>
        <View style={styles.iconWrap}>
          <Icon name="notifications-active" size={22} color="#FFFFFF" />
        </View>

        <View style={{ flex: 1 }}>
          <Text style={styles.title}>New Booking Request</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {incomingRequest.customer_name || 'A customer'} needs your service nearby
          </Text>

          {/* Animated line matching ProviderSearchSheet progress bar */}
          <View style={styles.progressTrack}>
            <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
          </View>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.rejectBtn, processing && { opacity: 0.6 }]}
          disabled={processing}
          onPress={handleReject}
          activeOpacity={0.8}
        >
          <Text style={styles.rejectBtnText}>Reject</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.acceptBtn, processing && { opacity: 0.8 }]}
          disabled={processing}
          onPress={handleAccept}
          activeOpacity={0.8}
        >
          <Text style={styles.acceptBtnText}>
            {processing ? 'Processing...' : 'Accept'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 12,
    marginTop: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#FFF1F8',
    borderWidth: 1,
    borderColor: '#FBCFE8',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#e546b3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1E293B',
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  progressTrack: {
    height: 6,
    width: '100%',
    backgroundColor: '#EEF2F6',
    borderRadius: 3,
    marginTop: 8,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#e546b3',
    borderRadius: 3,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  rejectBtn: {
    flex: 1,
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectBtnText: {
    color: '#DC2626',
    fontWeight: '700',
    fontSize: 14,
  },
  acceptBtn: {
    flex: 1,
    backgroundColor: '#e546b3',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});