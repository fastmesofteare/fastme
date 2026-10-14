import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  Modal,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Easing,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { supabase } from '../confi/supabase';
import { useProviderStore } from '../store/useProviderStore';
import CancelBookingRequestModal from './CancelBookingRequestModal';

const SEARCH_DURATION_MS = 25000;
const PROVIDER_SWAP_FADE_MS = 220;
const CONTENT_FADE_MS = 250;
const POLL_INTERVAL_MS = 4000;

function formatDistance(meters) {
  if (typeof meters !== 'number' || Number.isNaN(meters)) {
    return '—';
  }
  if (meters < 1000) {
    return `${Math.round(meters)}m away`;
  }
  return `${(meters / 1000).toFixed(1)}km away`;
}

export default function ProviderSearchSheet({
  visible,
  candidates,
  userId,
  location,
  locationAddress,
  description,
  sendBookingRequest,
  cancelBookingRequest,
  onAccepted,
  onCancel,
}) {
  const [phase, setPhase] = useState('searching');
  const [currentProvider, setCurrentProvider] = useState(null);
  const [statusMessage, setStatusMessage] = useState('Connecting to Provider...');
  const [timeLeft, setTimeLeft] = useState(25);

  const [alternativeProvider, setAlternativeProvider] = useState(null);
  const [rejectedProviderName, setRejectedProviderName] = useState('');

  // Cancel Confirmation Modal States
  const [cancelModalVisible, setCancelModalVisible] = useState(false);

  const mountedRef = useRef(true);

  const candidatesRef = useRef([]);
  const triedIdsRef = useRef(new Set());
  const searchStartedRef = useRef(false);

  const createdBookingsRef = useRef([]);
  const currentBookingRef = useRef(null);
  const currentProviderRef = useRef(null);
  const requestTokenRef = useRef(null);

  const channelRef = useRef(null);
  const countdownIntervalRef = useRef(null);
  const advanceTimeoutRef = useRef(null);
  const pollIntervalRef = useRef(null);

  const phaseRef = useRef('searching');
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

  const progressAnim = useRef(new Animated.Value(0)).current;
  const progressAnimationRef = useRef(null);
  const providerFadeAnim = useRef(new Animated.Value(0)).current;
  const contentFadeAnim = useRef(new Animated.Value(0)).current;
  const successScaleAnim = useRef(new Animated.Value(0.6)).current;

  const setPhaseSafe = useCallback((next) => {
    phaseRef.current = next;
    if (mountedRef.current) {
      setPhase(next);
    }
  }, []);

  const unsubscribeChannel = useCallback(() => {
    if (channelRef.current) {
      const channel = channelRef.current;
      channelRef.current = null;
      supabase.removeChannel(channel).catch(() => {});
    }
  }, []);

  const stopCountdown = useCallback(() => {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  const stopAdvanceTimer = useCallback(() => {
    if (advanceTimeoutRef.current) {
      clearTimeout(advanceTimeoutRef.current);
      advanceTimeoutRef.current = null;
    }
  }, []);

  const stopProgressAnimation = useCallback(() => {
    if (progressAnimationRef.current) {
      progressAnimationRef.current.stop();
      progressAnimationRef.current = null;
    }
  }, []);

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const stopEverything = useCallback(() => {
    stopCountdown();
    stopAdvanceTimer();
    stopProgressAnimation();
    stopPolling();
    unsubscribeChannel();
  }, [
    stopCountdown,
    stopAdvanceTimer,
    stopProgressAnimation,
    stopPolling,
    unsubscribeChannel,
  ]);

  const sweepAbandonedBookings = useCallback(
    async (exceptBookingId = null, sendSearchPush = false) => {
      const { userId: uid, cancelBookingRequest: cancelFn } = latestRef.current;
      if (!uid) return;

      const bookingsToCancel = createdBookingsRef.current.filter(
        (b) => b?.bookingId && b.bookingId !== exceptBookingId
      );

      for (const booking of bookingsToCancel) {
        try {
          if (sendSearchPush) {
            supabase.functions.invoke('cancel-booking-request', {
              body: {
                booking_id: booking.bookingId,
                user_id: uid,
                reason: 'search_cancelled',
              },
            }).catch(() => {});
          }

          if (typeof cancelFn === 'function') {
            cancelFn(uid, booking.providerId, booking.bookingId).catch(() => {});
          }
        } catch (err) {
          console.warn('sweepAbandonedBookings error:', err);
        }
      }

      createdBookingsRef.current = exceptBookingId
        ? createdBookingsRef.current.filter((b) => b.bookingId === exceptBookingId)
        : [];
    },
    []
  );

  const handleAccepted = useCallback(() => {
    if (phaseRef.current === 'found') return;

    stopEverything();
    requestTokenRef.current = null;

    const provider = currentProviderRef.current;
    const booking = currentBookingRef.current;

    if (!provider || !booking) return;

    setPhaseSafe('found');
    sweepAbandonedBookings(booking.id, false);

    successScaleAnim.setValue(0.6);

    Animated.spring(successScaleAnim, {
      toValue: 1,
      friction: 6,
      tension: 80,
      useNativeDriver: true,
    }).start();

    setTimeout(() => {
      if (!mountedRef.current) return;
      const { onAccepted: acceptedCallback } = latestRef.current;
      if (typeof acceptedCallback === 'function') {
        acceptedCallback({ provider, booking });
      }
    }, 900);
  }, [setPhaseSafe, stopEverything, sweepAbandonedBookings, successScaleAnim]);

  const tryNextProviderRef = useRef(null);

  const handleProviderUnavailable = useCallback(
    async (reason = 'timeout') => {
      if (phaseRef.current !== 'searching') return;

      const provider = currentProviderRef.current;
      const booking = currentBookingRef.current;

      stopEverything();

      if (requestTokenRef.current) {
        requestTokenRef.current.cancelled = true;
      }
      requestTokenRef.current = null;

      const { userId: uid, cancelBookingRequest: cancelFn } = latestRef.current;

      if (provider && booking && typeof cancelFn === 'function') {
        try {
          cancelFn(uid, provider.id, booking.id).catch(() => {});
        } catch (_) {}
      }

      createdBookingsRef.current = createdBookingsRef.current.filter(
        (item) => item.providerId !== provider?.id
      );

      currentBookingRef.current = null;
      triedIdsRef.current.add(provider?.id);
      progressAnim.setValue(0);

      const nextProvider = candidatesRef.current.find(
        (p) => p?.id && !triedIdsRef.current.has(p.id)
      );

      if (!nextProvider) {
        setRejectedProviderName(provider?.full_name || 'The professional');
        setPhaseSafe('exhausted');
        return;
      }

      setRejectedProviderName(provider?.full_name || 'Professional');
      setAlternativeProvider(nextProvider);
      setPhaseSafe('redirect_choice');
    },
    [stopEverything, progressAnim, setPhaseSafe]
  );

  const subscribeToBooking = useCallback(
    (bookingId) => {
      unsubscribeChannel();
      try {
        const channel = supabase
          .channel(`emergency-search-${bookingId}-${Date.now()}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'bookings',
              filter: `id=eq.${bookingId}`,
            },
            (payload) => {
              const status = payload?.new?.status;
              if (status === 'accepted') {
                handleAccepted();
              } else if (['rejected', 'declined', 'cancelled'].includes(status)) {
                handleProviderUnavailable('declined');
              }
            }
          )
          .subscribe();

        channelRef.current = channel;
      } catch (error) {
        console.warn('ProviderSearchSheet: subscribeToBooking error', error?.message);
      }
    },
    [handleAccepted, handleProviderUnavailable, unsubscribeChannel]
  );

  const startPolling = useCallback(
    (bookingId) => {
      stopPolling();
      pollIntervalRef.current = setInterval(async () => {
        if (!mountedRef.current || phaseRef.current !== 'searching') {
          stopPolling();
          return;
        }

        try {
          const { data } = await supabase
            .from('bookings')
            .select('status')
            .eq('id', bookingId)
            .maybeSingle();

          if (!data) return;

          if (data.status === 'accepted') {
            handleAccepted();
          } else if (['rejected', 'declined', 'cancelled'].includes(data.status)) {
            handleProviderUnavailable('declined');
          }
        } catch (_) {}
      }, POLL_INTERVAL_MS);
    },
    [handleAccepted, handleProviderUnavailable, stopPolling]
  );

  const startAttemptTimers = useCallback(() => {
    stopCountdown();
    stopProgressAnimation();

    setTimeLeft(25);
    progressAnim.setValue(0);
    let remaining = 25;

    countdownIntervalRef.current = setInterval(() => {
      remaining -= 1;
      if (mountedRef.current) {
        setTimeLeft(Math.max(remaining, 0));
      }
      if (remaining <= 0) {
        stopCountdown();
      }
    }, 1000);

    progressAnimationRef.current = Animated.timing(progressAnim, {
      toValue: 1,
      duration: SEARCH_DURATION_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });

    progressAnimationRef.current.start(({ finished }) => {
      if (finished && mountedRef.current && phaseRef.current === 'searching') {
        handleProviderUnavailable('timeout');
      }
    });
  }, [handleProviderUnavailable, progressAnim, stopCountdown, stopProgressAnimation]);

  const attemptRequest = useCallback(
    async (provider) => {
      const requestToken = {
        providerId: provider.id,
        cancelled: false,
      };

      requestTokenRef.current = requestToken;
      currentBookingRef.current = null;

      try {
        const {
          userId: uid,
          location: latestLocation,
          locationAddress: latestAddress,
          description: latestDescription,
          sendBookingRequest: sendFn,
        } = latestRef.current;

        if (!uid || !provider?.id || typeof sendFn !== 'function') {
          throw new Error('Missing booking request information');
        }

        const result = await sendFn(
          uid,
          provider.id,
          latestLocation,
          latestAddress,
          latestDescription
        );

        if (requestToken.cancelled || requestTokenRef.current !== requestToken) {
          return;
        }

        const booking = result?.booking || result?.data || result;
        if (!booking?.id) {
          throw new Error('Booking was not created');
        }

        currentBookingRef.current = booking;

        createdBookingsRef.current.push({
          providerId: provider.id,
          bookingId: booking.id,
        });

        subscribeToBooking(booking.id);
        startPolling(booking.id);
        startAttemptTimers();
      } catch (error) {
        console.warn('ProviderSearchSheet request failed:', error?.message);
        if (requestToken.cancelled || requestTokenRef.current !== requestToken) return;
        requestTokenRef.current = null;
        handleProviderUnavailable('timeout');
      }
    },
    [handleProviderUnavailable, startAttemptTimers, startPolling, subscribeToBooking]
  );

  const tryNextProvider = useCallback(
    (message = 'Connecting to Provider...') => {
      const next = candidatesRef.current.find(
        (provider) => provider?.id && !triedIdsRef.current.has(provider.id)
      );

      if (!next) {
        stopEverything();
        currentProviderRef.current = null;
        currentBookingRef.current = null;
        requestTokenRef.current = null;
        setCurrentProvider(null);
        setPhaseSafe('exhausted');
        sweepAbandonedBookings(null, false);
        return;
      }

      triedIdsRef.current.add(next.id);
      setPhaseSafe('searching');
      setStatusMessage(message);

      Animated.timing(providerFadeAnim, {
        toValue: 0,
        duration: currentProviderRef.current ? PROVIDER_SWAP_FADE_MS : 0,
        useNativeDriver: true,
      }).start(() => {
        currentProviderRef.current = next;
        if (mountedRef.current) {
          setCurrentProvider(next);
        }

        Animated.timing(providerFadeAnim, {
          toValue: 1,
          duration: PROVIDER_SWAP_FADE_MS,
          useNativeDriver: true,
        }).start();
      });

      attemptRequest(next);
    },
    [attemptRequest, providerFadeAnim, setPhaseSafe, stopEverything, sweepAbandonedBookings]
  );

  tryNextProviderRef.current = tryNextProvider;

  useEffect(() => {
    if (!Array.isArray(candidates) || candidates.length === 0) return;
    const newCandidateIds = candidates.map((c) => c?.id).filter(Boolean);
    const currentCandidateIds = candidatesRef.current.map((c) => c?.id).filter(Boolean);

    const hasActualChange =
      newCandidateIds.length !== currentCandidateIds.length ||
      newCandidateIds.some((id) => !currentCandidateIds.includes(id));

    if (hasActualChange) {
      candidatesRef.current = candidates;
    }
  }, [candidates]);

  useEffect(() => {
    if (!visible) {
      searchStartedRef.current = false;
      return;
    }
    if (searchStartedRef.current) return;

    searchStartedRef.current = true;
    stopEverything();

    triedIdsRef.current = new Set();
    createdBookingsRef.current = [];
    currentBookingRef.current = null;
    currentProviderRef.current = null;
    requestTokenRef.current = null;

    candidatesRef.current = Array.isArray(candidates) ? candidates : [];
    setCurrentProvider(null);
    setAlternativeProvider(null);

    setPhaseSafe('searching');
    setStatusMessage('Connecting to Provider...');
    setTimeLeft(25);

    progressAnim.setValue(0);
    providerFadeAnim.setValue(0);
    contentFadeAnim.setValue(0);

    Animated.timing(contentFadeAnim, {
      toValue: 1,
      duration: CONTENT_FADE_MS,
      useNativeDriver: true,
    }).start();

    if (candidatesRef.current.length === 0) {
      setPhaseSafe('exhausted');
      return;
    }

    tryNextProvider('Connecting to Provider...');
  }, [visible]);

  useEffect(() => {
    if (phase === 'found' || phase === 'exhausted') {
      contentFadeAnim.setValue(0);
      Animated.timing(contentFadeAnim, {
        toValue: 1,
        duration: CONTENT_FADE_MS,
        useNativeDriver: true,
      }).start();
    }
  }, [phase, contentFadeAnim]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopEverything();
    };
  }, [stopEverything]);

  // INSTANT CANCEL - DISMISSES OVERLAYS & SENDS NOTIFICATIONS IN BACKGROUND
  const executeSearchCancellation = useCallback(() => {
    const provider = currentProviderRef.current;
    const uid = latestRef.current.userId;

    if (
      requestTokenRef.current &&
      (!provider || requestTokenRef.current.providerId === provider.id)
    ) {
      requestTokenRef.current.cancelled = true;
    }

    // 1. Immediately kill timers & dismiss all modals without waiting
    stopEverything();
    setCancelModalVisible(false);

    const bookingsToCancel = [...createdBookingsRef.current];
    createdBookingsRef.current = [];
    currentBookingRef.current = null;
    currentProviderRef.current = null;
    searchStartedRef.current = false;
    setPhaseSafe('searching');

    // 2. Instant Zustand optimistic update
    if (provider?.id) {
      const currentList = useProviderStore.getState().providers || [];
      const updatedList = currentList.map((p) =>
        p.id === provider.id ? { ...p, bookingStatus: 'cancelled', booking_id: null } : p
      );
      useProviderStore.setState({ providers: updatedList, activeBooking: null });
    }

    // 3. Callback parent immediately
    const { onCancel: cancelCallback, cancelBookingRequest: cancelFn } = latestRef.current;
    if (typeof cancelCallback === 'function') {
      cancelCallback();
    }

    // 4. Background notification dispatch (fire-and-forget)
    if (uid && bookingsToCancel.length > 0) {
      bookingsToCancel.forEach((b) => {
        if (b?.bookingId) {
          supabase.functions
            .invoke('cancel-booking-request', {
              body: {
                booking_id: b.bookingId,
                user_id: uid,
                reason: 'search_cancelled',
              },
            })
            .catch(() => {});

          if (typeof cancelFn === 'function') {
            cancelFn(uid, b.providerId, b.bookingId).catch(() => {});
          }
        }
      });
    }
  }, [setPhaseSafe, stopEverything]);

  const handleCancelPress = useCallback(() => {
    setCancelModalVisible(true);
  }, []);

  const handleRedirectYes = useCallback(() => {
    if (alternativeProvider) {
      currentProviderRef.current = alternativeProvider;
      setCurrentProvider(alternativeProvider);

      setPhaseSafe('searching');
      setStatusMessage('Connecting to Provider...');
      setAlternativeProvider(null);

      progressAnim.setValue(0);

      Animated.timing(providerFadeAnim, {
        toValue: 1,
        duration: PROVIDER_SWAP_FADE_MS,
        useNativeDriver: true,
      }).start();

      attemptRequest(alternativeProvider);
    }
  }, [alternativeProvider, setPhaseSafe, progressAnim, providerFadeAnim, attemptRequest]);

  const handleRedirectNo = useCallback(() => {
    executeSearchCancellation();
  }, [executeSearchCancellation]);

  useEffect(() => {
    if (!visible || phase !== 'exhausted') return undefined;
    const timer = setTimeout(() => {
      if (mountedRef.current && phaseRef.current === 'exhausted') {
        executeSearchCancellation();
      }
    }, 3000);
    return () => clearTimeout(timer);
  }, [visible, phase, executeSearchCancellation]);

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
          <Animated.View style={[styles.sheet, { opacity: contentFadeAnim }]}>
            {phase === 'searching' && (
              <>
                <View style={styles.headerRow}>
                  <Text style={styles.headerEmoji}>🔗</Text>
                  <Text style={styles.headerTitle}>Connecting to Provider...</Text>
                </View>

                <Text style={styles.statusMessage}>{statusMessage}</Text>

                <View style={styles.progressTrack}>
                  <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
                </View>

                <Animated.View style={{ opacity: providerFadeAnim }}>
                  {currentProvider && (
                    <>
                      <Text style={styles.contactingLabel}>Currently connecting to:</Text>
                      <View style={styles.providerRow}>
                        {currentProvider.avatar_url ? (
                          <Image
                            source={{ uri: currentProvider.avatar_url }}
                            style={styles.avatar}
                          />
                        ) : (
                          <View style={[styles.avatar, styles.avatarFallback]}>
                            <Icon name="person" size={26} color="#94A3B8" />
                          </View>
                        )}

                        <View style={styles.providerInfo}>
                          <View style={styles.providerNameRow}>
                            <Text style={styles.providerName} numberOfLines={1}>
                              {currentProvider.full_name || 'Professional'}
                            </Text>
                            {currentProvider.is_verified === true && (
                              <View style={styles.verifiedBadge}>
                                <Icon name="verified" size={17} color="#1D9BF0" />
                              </View>
                            )}
                          </View>

                          <Text style={styles.providerProfession} numberOfLines={1}>
                            {currentProvider.profession || 'Professional'}
                          </Text>

                          <Text style={styles.providerDistance}>
                            {formatDistance(currentProvider.distanceMeters)}
                          </Text>
                        </View>
                      </View>
                    </>
                  )}
                </Animated.View>

                <Text style={styles.timeRemaining}>
                  Time remaining:{' '}
                  <Text style={styles.timeRemainingValue}>{timeLeft}s</Text>
                </Text>

                <TouchableOpacity style={styles.cancelButton} onPress={handleCancelPress}>
                  <Text style={styles.cancelButtonText}>Cancel Search</Text>
                </TouchableOpacity>
              </>
            )}

            {phase === 'redirect_choice' && (
              <Animated.View style={[styles.centerBlock, { opacity: contentFadeAnim }]}>
                <Text style={styles.unavailableEmoji}>😔</Text>
                <Text style={styles.unavailableTitle}>
                  Oops! {rejectedProviderName} is not available
                </Text>
                <Text style={styles.unavailableSubtitle}>
                  But we found another {currentProvider?.profession || 'professional'}!
                </Text>

                {alternativeProvider && (
                  <>
                    <Text style={styles.alternativeLabel}>
                      How about this professional?
                    </Text>

                    <View style={styles.alternativeProviderCard}>
                      {alternativeProvider.avatar_url ? (
                        <Image
                          source={{ uri: alternativeProvider.avatar_url }}
                          style={styles.alternativeAvatar}
                        />
                      ) : (
                        <View style={[styles.alternativeAvatar, styles.avatarFallback]}>
                          <Icon name="person" size={32} color="#94A3B8" />
                        </View>
                      )}

                      <View style={styles.alternativeInfo}>
                        <View style={styles.alternativeNameRow}>
                          <Text style={styles.alternativeName} numberOfLines={1}>
                            {alternativeProvider.full_name || 'Professional'}
                          </Text>
                          {alternativeProvider.is_verified === true && (
                            <View style={styles.verifiedBadge}>
                              <Icon name="verified" size={16} color="#1D9BF0" />
                            </View>
                          )}
                        </View>

                        <Text style={styles.alternativeProfession} numberOfLines={1}>
                          {alternativeProvider.profession || 'Professional'}
                        </Text>

                        <Text style={styles.alternativeDistance}>
                          {formatDistance(alternativeProvider.distanceMeters)}
                        </Text>
                      </View>
                    </View>
                  </>
                )}

                <Text style={styles.confirmQuestion}>Want to book them?</Text>

                <View style={styles.choiceButtonContainer}>
                  <TouchableOpacity
                    style={styles.acceptRedirectButton}
                    onPress={handleRedirectYes}
                  >
                    <Text style={styles.acceptRedirectButtonText}>Yes, Book Now</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.rejectRedirectButton}
                    onPress={handleRedirectNo}
                  >
                    <Text style={styles.rejectRedirectButtonText}>No, Cancel</Text>
                  </TouchableOpacity>
                </View>
              </Animated.View>
            )}

            {phase === 'found' && (
              <Animated.View
                style={[
                  styles.centerBlock,
                  { transform: [{ scale: successScaleAnim }] },
                ]}
              >
                <View style={styles.successIconCircle}>
                  <Icon name="check" size={42} color="#10B981" />
                </View>

                <Text style={styles.successTitle}>Request Accepted!</Text>

                {currentProvider && (
                  <View style={styles.foundProviderNameRow}>
                    <Text style={styles.successSubtitle} numberOfLines={1}>
                      {currentProvider.full_name || 'Professional'}
                    </Text>
                    {currentProvider.is_verified === true && (
                      <View style={styles.verifiedBadge}>
                        <Icon name="verified" size={17} color="#1D9BF0" />
                      </View>
                    )}
                  </View>
                )}

                <Text style={[styles.successSubtitle, { marginTop: 5 }]}>
                  accepted your request.
                </Text>
              </Animated.View>
            )}

            {phase === 'exhausted' && (
              <View style={styles.centerBlock}>
                <Text style={styles.exhaustedEmoji}>😔</Text>
                <Text style={styles.exhaustedTitle}>
                  {rejectedProviderName
                    ? `${rejectedProviderName} didn't accept your request`
                    : "The professional didn't accept your request"}
                </Text>
                <Text style={styles.exhaustedSubtitle}>
                  There's no other professional available for this right now. Please try again later.
                </Text>

                <TouchableOpacity
                  style={styles.exhaustedCancelButton}
                  onPress={executeSearchCancellation}
                >
                  <Text style={styles.exhaustedCancelButtonText}>Okay</Text>
                </TouchableOpacity>
              </View>
            )}
          </Animated.View>
        </View>
      </Modal>

      {/* Cancel Search Modal */}
      <CancelBookingRequestModal
        visible={cancelModalVisible}
        booking={currentProvider}
        isSearchCancellation={true}
        loading={false}
        onCancel={() => setCancelModalVisible(false)}
        onConfirm={executeSearchCancellation}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 36,
    minHeight: 340,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  headerEmoji: {
    fontSize: 20,
    marginRight: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1E293B',
    flexShrink: 1,
  },
  statusMessage: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 18,
    marginTop: 2,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#F1F5F9',
    overflow: 'hidden',
    marginBottom: 20,
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: '#e546b3',
  },
  contactingLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
    marginBottom: 10,
  },
  providerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#F1F5F9',
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  providerInfo: {
    flex: 1,
    marginLeft: 12,
  },
  providerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  providerName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
    flexShrink: 1,
  },
  verifiedBadge: {
    marginLeft: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  providerProfession: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 2,
  },
  providerDistance: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 3,
  },
  timeRemaining: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 18,
  },
  timeRemainingValue: {
    fontWeight: '800',
    color: '#1E293B',
  },
  cancelButton: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    width: '100%',
  },
  cancelButtonText: {
    color: '#1E293B',
    fontWeight: '700',
    fontSize: 14,
  },
  centerBlock: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  unavailableEmoji: {
    fontSize: 48,
    marginBottom: 12,
  },
  unavailableTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1E293B',
    textAlign: 'center',
    marginBottom: 8,
  },
  unavailableSubtitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 24,
  },
  alternativeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94A3B8',
    marginBottom: 12,
    marginTop: 8,
  },
  alternativeProviderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 16,
    marginBottom: 24,
    width: '100%',
  },
  alternativeAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#E2E8F0',
    marginRight: 12,
  },
  alternativeInfo: {
    flex: 1,
  },
  alternativeNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  alternativeName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
    flexShrink: 1,
  },
  alternativeProfession: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 2,
  },
  alternativeDistance: {
    fontSize: 12,
    color: '#94A3B8',
  },
  confirmQuestion: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    textAlign: 'center',
    marginBottom: 16,
  },
  choiceButtonContainer: {
    width: '100%',
    gap: 12,
  },
  acceptRedirectButton: {
    backgroundColor: '#e546b3',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    width: '100%',
  },
  acceptRedirectButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  rejectRedirectButton: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    width: '100%',
  },
  rejectRedirectButtonText: {
    color: '#1E293B',
    fontWeight: '700',
    fontSize: 15,
  },
  successIconCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#1E293B',
    marginBottom: 6,
  },
  foundProviderNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
  },
  successSubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  exhaustedEmoji: {
    fontSize: 40,
    marginBottom: 12,
  },
  exhaustedTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
    textAlign: 'center',
    marginBottom: 4,
  },
  exhaustedSubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 24,
  },
  exhaustedCancelButton: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    width: '100%',
  },
  exhaustedCancelButtonText: {
    color: '#1E293B',
    fontWeight: '700',
    fontSize: 14,
  },
});