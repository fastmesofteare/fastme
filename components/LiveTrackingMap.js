import React, { useRef, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Dimensions, Image } from 'react-native';
import MapView, { Polyline, AnimatedRegion, Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import Icon from 'react-native-vector-icons/MaterialIcons';
// removed Animatable to avoid extra native animated nodes
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';

const { width } = Dimensions.get('window');

const LiveTrackingMap = ({
  providerLocation,
  customerLocation,
  routeCoordinates,
  selectedRequest,
  onClose,
  onComplete,
  onCall,
  onChat,
  onCancel,
  isProviderSide = false,
  // When true (default), this component watches the current device's own
  // GPS position and keeps its own marker moving live, instead of only
  // relying on whatever providerLocation/customerLocation the parent
  // passed in (which may be stale/one-shot). Set to false if the parent
  // screen already runs its own location watcher and just wants this
  // component to render props as-is.
  trackOwnLocation = true,
  // Called with { latitude, longitude } whenever a fresh GPS fix for the
  // current device comes in, so the parent can persist it (e.g. push to
  // Supabase) — mirrors what ReceivedRequests.js's own watcher does.
  onLocationUpdate,
}) => {
  const mapRef = useRef(null);

  // The device's own live-tracked location. Falls back to whichever prop
  // corresponds to "me" (provider vs customer) until the first GPS fix
  // arrives, so the map never renders empty.
  const [ownLocation, setOwnLocation] = useState(
    isProviderSide ? providerLocation : customerLocation
  );
  const smoothedOwnRef = useRef(null);
  const locationSubscriptionRef = useRef(null);

  const smoothLocation = (prevSmoothed, rawLocation, alpha = 0.35) => {
    if (!prevSmoothed) return rawLocation;
    return {
      latitude: prevSmoothed.latitude + alpha * (rawLocation.latitude - prevSmoothed.latitude),
      longitude: prevSmoothed.longitude + alpha * (rawLocation.longitude - prevSmoothed.longitude),
    };
  };

  // Effective locations used for rendering: our own GPS-tracked position
  // takes priority over the prop once available; the other party always
  // comes from whatever the parent is passing down (their live updates
  // arrive over realtime elsewhere in the app).
  const effectiveProviderLocation = isProviderSide ? (ownLocation || providerLocation) : providerLocation;
  const effectiveCustomerLocation = isProviderSide ? customerLocation : (ownLocation || customerLocation);

  // AnimatedRegion instances: create once
  const providerCoord = useRef(
    new AnimatedRegion({
      latitude: effectiveProviderLocation?.latitude || 0,
      longitude: effectiveProviderLocation?.longitude || 0,
      latitudeDelta: 0.015,
      longitudeDelta: 0.015,
    })
  ).current;

  const customerCoord = useRef(
    new AnimatedRegion({
      latitude: effectiveCustomerLocation?.latitude || 0,
      longitude: effectiveCustomerLocation?.longitude || 0,
      latitudeDelta: 0.015,
      longitudeDelta: 0.015,
    })
  ).current;

  const insets = useSafeAreaInsets();

  // Throttled animator helper: avoids creating too many native animation timing calls.
  const makeThrottledAnimator = (minIntervalMs = 800) => {
    const last = { current: 0 };
    return (animatedRegion, lat, lng, duration = 800) => {
      if (!animatedRegion) return;
      const now = Date.now();
      // If too soon since last timing animation, just set value (no native timing allocation)
      if (now - last.current < minIntervalMs) {
        try {
          if (typeof animatedRegion.setValue === 'function') {
            animatedRegion.setValue({ latitude: lat, longitude: lng });
          }
        } catch (e) {
          // ignore
        }
        return;
      }
      last.current = now;

      try {
        // stop any previous animation on this region
        if (typeof animatedRegion.stopAnimation === 'function') {
          try { animatedRegion.stopAnimation(); } catch (e) {}
        }

        if (typeof animatedRegion.timing === 'function') {
          animatedRegion.timing({ latitude: lat, longitude: lng, duration }).start();
        } else if (typeof animatedRegion.setValue === 'function') {
          animatedRegion.setValue({ latitude: lat, longitude: lng });
        }
      } catch (e) {
        try { animatedRegion.setValue({ latitude: lat, longitude: lng }); } catch (_) {}
      }
    };
  };

  const animateProviderThrottled = useRef(makeThrottledAnimator(800)).current;
  const animateCustomerThrottled = useRef(makeThrottledAnimator(800)).current;

  // Watch the current device's own GPS position live, so this component
  // no longer depends solely on a location computed elsewhere and passed
  // down as a prop. Whichever side we're on (provider or customer), our
  // own marker updates in real time as the device moves.
  useEffect(() => {
    let cancelled = false;

    async function startWatching() {
      if (!trackOwnLocation) return;
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted' || cancelled) return;

        if (locationSubscriptionRef.current) {
          locationSubscriptionRef.current.remove();
          locationSubscriptionRef.current = null;
        }

        locationSubscriptionRef.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 5 },
          (loc) => {
            if (cancelled) return;
            const raw = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
            const smoothed = smoothLocation(smoothedOwnRef.current, raw);
            smoothedOwnRef.current = smoothed;
            setOwnLocation(smoothed);
            if (typeof onLocationUpdate === 'function') {
              try { onLocationUpdate(smoothed); } catch (e) {}
            }
          }
        );
      } catch (err) {
        console.warn('LiveTrackingMap: location watch failed', err);
      }
    }

    startWatching();

    return () => {
      cancelled = true;
      if (locationSubscriptionRef.current) {
        locationSubscriptionRef.current.remove();
        locationSubscriptionRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackOwnLocation]);

  // Smooth camera follow
  useEffect(() => {
    if (!effectiveProviderLocation || !mapRef.current) return;

    const camera = {
      center: { latitude: effectiveProviderLocation.latitude, longitude: effectiveProviderLocation.longitude },
      pitch: 45,
      heading: 0,
      altitude: 800,
      zoom: 17,
    };

    if (mapRef.current.animateCamera) {
      try {
        mapRef.current.animateCamera(camera, { duration: 1200 });
      } catch (e) {
        // ignore
      }
    }
  }, [effectiveProviderLocation]);

  // Fit both markers initially
  useEffect(() => {
    if (effectiveProviderLocation && effectiveCustomerLocation && mapRef.current) {
      try {
        if (mapRef.current.fitToCoordinates) {
          mapRef.current.fitToCoordinates(
            [
              { latitude: effectiveProviderLocation.latitude, longitude: effectiveProviderLocation.longitude },
              { latitude: effectiveCustomerLocation.latitude, longitude: effectiveCustomerLocation.longitude },
            ],
            { edgePadding: { top: 80, right: 80, bottom: 220 + insets.bottom, left: 80 }, animated: true }
          );
        }
      } catch (e) {
        // ignore
      }
    }
    // include insets intentionally so fit adjusts for bottom safe area
  }, [effectiveProviderLocation, effectiveCustomerLocation, insets.bottom]);

  // Animate provider marker (throttled)
  useEffect(() => {
    if (!effectiveProviderLocation) return;
    animateProviderThrottled(providerCoord, effectiveProviderLocation.latitude, effectiveProviderLocation.longitude, 800);
  }, [effectiveProviderLocation, animateProviderThrottled, providerCoord]);

  // Animate customer marker (throttled)
  useEffect(() => {
    if (!effectiveCustomerLocation) return;
    animateCustomerThrottled(customerCoord, effectiveCustomerLocation.latitude, effectiveCustomerLocation.longitude, 800);
  }, [effectiveCustomerLocation, animateCustomerThrottled, customerCoord]);

  // Cleanup/stop animations on unmount to free native nodes.
  useEffect(() => {
    return () => {
      try {
        if (providerCoord && typeof providerCoord.stopAnimation === 'function') providerCoord.stopAnimation();
      } catch (e) {}
      try {
        if (customerCoord && typeof customerCoord.stopAnimation === 'function') customerCoord.stopAnimation();
      } catch (e) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Distance and ETA helpers (same logic as ReceivedRequests)
  const calculateDistance = (lat1, lng1, lat2, lng2) => {
    if (!lat1 || !lng1 || !lat2 || !lng2) return null;
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) *
      Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const estimateMinutes = (meters) => {
    if (meters == null) return null;
    const minutes = (meters / 1000 / 25) * 60; // ~25 km/h
    return Math.max(1, Math.round(minutes));
  };

  const meters = useMemo(() => {
    return calculateDistance(
      effectiveProviderLocation?.latitude,
      effectiveProviderLocation?.longitude,
      effectiveCustomerLocation?.latitude,
      effectiveCustomerLocation?.longitude,
    );
  }, [effectiveProviderLocation, effectiveCustomerLocation]);

  const etaMinutes = useMemo(() => estimateMinutes(meters), [meters]);

  const distanceLabel =
    meters == null ? '—' : meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
  const etaLabel = etaMinutes == null ? '—' : `${etaMinutes} min`;

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={styles.map}
        showsBuildings
        showsTraffic={false}
        mapType="standard"
        initialRegion={{
          latitude: effectiveProviderLocation?.latitude || effectiveCustomerLocation?.latitude || 9.0765,
          longitude: effectiveProviderLocation?.longitude || effectiveCustomerLocation?.longitude || 7.3986,
          latitudeDelta: 0.03,
          longitudeDelta: 0.03,
        }}
      >
        {/* Provider Marker */}
        {effectiveProviderLocation && (
          <Marker.Animated
            coordinate={providerCoord}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            {/* Static marker (no Animatable pulse) to avoid endless native animated nodes */}
            <View style={styles.providerMarker}>
              <Icon name="build" size={26} color="#fff" />
            </View>
          </Marker.Animated>
        )}

        {/* Customer Marker */}
        {effectiveCustomerLocation && (
          <Marker.Animated
            coordinate={customerCoord}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.customerMarkerContainer}>
              <View style={styles.customerMarkerPulse} />
              <View style={styles.customerMarker} />
            </View>
          </Marker.Animated>
        )}

        {/* Route */}
        {routeCoordinates?.length > 1 && (
          <Polyline
            coordinates={routeCoordinates}
            strokeColor="#3b82f6"
            strokeWidth={5}
            lineCap="round"
            lineJoin="round"
          />
        )}
      </MapView>

      {/* Bottom info card (floating sheet) - respect safe area bottom inset */}
      <View style={[styles.infoCard, { bottom: 16 + insets.bottom }]}>
        <View style={styles.infoHeader}>
          <Image
            source={{
              uri: selectedRequest?.profiles?.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedRequest?.profiles?.full_name || selectedRequest?.customer_name || 'Customer')}`,
            }}
            style={styles.avatar}
          />
          <View style={styles.infoDetails}>
            <Text style={styles.name}>{selectedRequest?.profiles?.full_name || selectedRequest?.customer_name}</Text>
            <Text style={styles.profession} numberOfLines={2}>{selectedRequest?.customer_address}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontWeight: '800', color: '#e546b3', fontSize: 14 }}>{etaLabel}</Text>
            <Text style={{ color: '#94A3B8', fontSize: 12 }}>{distanceLabel}</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.actionsRow}>
          <TouchableOpacity style={[styles.actionBtn, styles.callBtn]} onPress={() => onCall && onCall(selectedRequest?.profiles?.phone || selectedRequest?.customer_phone)}>
            <Icon name="call" size={20} color="#fff" />
            <Text style={[styles.actionText, { color: '#fff' }]}>Call</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.actionBtn, styles.chatBtn]} onPress={() => onChat && onChat()}>
            <Icon name="chat" size={20} color="#e546b3" />
            <Text style={[styles.actionText, { color: '#e546b3' }]}>Chat</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.actionBtn, styles.completeBtn]} onPress={() => onComplete && onComplete()}>
            <Icon name="done" size={20} color="#fff" />
            <Text style={[styles.actionText, { color: '#fff' }]}>Complete</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.actionBtn, styles.cancelBtn]} onPress={() => onCancel && onCancel()}>
            <Icon name="close" size={20} color="#fff" />
            <Text style={[styles.actionText, { color: '#fff' }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  providerMarker: {
    backgroundColor: '#e546b3',
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 8,
  },
  customerMarkerContainer: { alignItems: 'center', justifyContent: 'center' },
  customerMarker: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#3b82f6',
    borderWidth: 3,
    borderColor: '#fff',
  },
  customerMarkerPulse: {
    position: 'absolute',
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#3b82f6',
    opacity: 0.18,
  },
  infoCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 12,
  },
  infoHeader: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  infoDetails: { marginLeft: 14, flex: 1 },
  name: { fontSize: 16, fontWeight: '700', color: '#1E293B' },
  profession: { fontSize: 13, color: '#64748B' },
  divider: { height: 1, backgroundColor: '#E2E8F0', marginVertical: 10 },
  actionsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  actionBtn: { flex: 1, alignItems: 'center', paddingVertical: 10, marginHorizontal: 6, borderRadius: 10 },
  actionText: { marginTop: 6, fontSize: 13, fontWeight: '700' },
  callBtn: { backgroundColor: '#059669' },
  chatBtn: { backgroundColor: '#FCE7F3', borderWidth: 0, justifyContent: 'center', alignItems: 'center' },
  completeBtn: { backgroundColor: '#10B981' },
  cancelBtn: { backgroundColor: '#EF4444' },
});

export default LiveTrackingMap;