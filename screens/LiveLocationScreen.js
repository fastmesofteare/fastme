// screens/LiveLocationScreen.js
//
// Live map screen. Uses useLiveTrackingStore as the single source
// of truth for live location & realtime subscription handling.
// - Provider role: requests permission and writes provider_live_* into bookings.
// - Customer role: subscribes to booking updates and displays provider movements.
//
// Preserves your UI & styling from your original file.

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  StatusBar,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import Icon from 'react-native-vector-icons/MaterialIcons';

import { useLiveTrackingStore } from '../store/useLiveTrackingStore';
import { fetchRoadRoute, googleMapsDirectionsUrl } from '../utils/routeService';

const PINK = '#E91E63';
const BLUE = '#2F6FED';
const INK = '#1E293B';
const INK_SOFT = '#64748B';

export default function LiveLocationScreen({ navigation, route }) {
  const { booking, role } = route.params || {};
  const bookingId = booking?.id;
  const insets = useSafeAreaInsets();
  const mapRef = useRef(null);

  // store bindings
  const hydrateFromCache = useLiveTrackingStore((s) => s.hydrateFromCache);
  const startLiveTracking = useLiveTrackingStore((s) => s.startLiveTracking);
  const stopLiveTracking = useLiveTrackingStore((s) => s.stopLiveTracking);
  const myLocation = useLiveTrackingStore((s) => s.myLocation);
  const counterpartLocation = useLiveTrackingStore((s) => s.counterpartLocation);
  const active = useLiveTrackingStore((s) => s.active);
  const permissionDenied = useLiveTrackingStore((s) => s.permissionDenied);
  const error = useLiveTrackingStore((s) => s.error);

  const [starting, setStarting] = useState(true);
  const [routeCoords, setRouteCoords] = useState([]);

  // Throttle route requests — only fetch when provider has moved > ROUTE_MIN_MOVE_M
  const ROUTE_MIN_MOVE_M = 30;
  const lastRouteOriginRef = useRef(null);
  const routeFetchDebounceRef = useRef(null);

  // Determine which coordinates are "provider" and which are "customer" for map rendering
  const providerLoc = role === 'provider' ? myLocation : counterpartLocation;
  const customerLoc = role === 'customer' ? myLocation : (booking?.customer_latitude && booking?.customer_longitude ? { latitude: booking.customer_latitude, longitude: booking.customer_longitude } : null);

  // hydrate caches quickly on mount (safe, no permission prompt)
  useEffect(() => {
    if (!bookingId || !role) return;
    (async () => {
      try {
        await hydrateFromCache(bookingId, role);
      } catch (e) {
        // ignore
      }
    })();
  }, [bookingId, role, hydrateFromCache]);

  // Start subscription / watcher when screen opens. Only providers will get a watcher & permission prompt.
  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!bookingId || !role) {
        setStarting(false);
        return;
      }

      // If booking object provided, pass it (store uses it to check status quickly)
      const ok = await startLiveTracking(bookingId, role, booking);
      if (!mounted) return;
      setStarting(false);
      if (!ok) {
        // start failed (permission denied or other). If provider and permission denied, leave UI to handle.
      }
    })();

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, role]);

  // Ensure tracking stops when screen loses focus / unmounts
  useFocusEffect(
    useCallback(() => {
      return () => {
        stopLiveTracking();
      };
    }, [stopLiveTracking])
  );

  // Fit map to provider + customer when both available
  useEffect(() => {
    if (mapRef.current && providerLoc && (customerLoc || providerLoc)) {
      try {
        const coords = [providerLoc];
        if (customerLoc) coords.push(customerLoc);
        mapRef.current.fitToCoordinates(coords, {
          edgePadding: { top: 80, right: 60, bottom: 220, left: 60 },
          animated: true,
        });
      } catch (e) {
        // ignore
      }
    }
  }, [providerLoc?.latitude, providerLoc?.longitude, customerLoc?.latitude, customerLoc?.longitude]);

  // Road-following polyline — fetch when either loc exists and provider moves a meaningful amount.
  useEffect(() => {
    if (!providerLoc || !customerLoc) {
      setRouteCoords([]);
      lastRouteOriginRef.current = null;
      return;
    }

    const origin = providerLoc;
    const destination = customerLoc;

    const lastOrigin = lastRouteOriginRef.current;
    const shouldFetch =
      !lastOrigin ||
      (Math.hypot(origin.latitude - lastOrigin.latitude, origin.longitude - lastOrigin.longitude) * 111000) > ROUTE_MIN_MOVE_M;

    if (!shouldFetch) return;

    if (routeFetchDebounceRef.current) clearTimeout(routeFetchDebounceRef.current);
    // debounce a little to avoid rapid-request bursts
    routeFetchDebounceRef.current = setTimeout(async () => {
      try {
        const coords = await fetchRoadRoute(origin, destination);
        setRouteCoords(coords || []);
        lastRouteOriginRef.current = origin;
      } catch (err) {
        console.warn('fetchRoadRoute failed', err);
      }
    }, 600);

    return () => {
      if (routeFetchDebounceRef.current) clearTimeout(routeFetchDebounceRef.current);
    };
  }, [providerLoc?.latitude, providerLoc?.longitude, customerLoc?.latitude, customerLoc?.longitude]);

  function openInGoogleMaps() {
    const origin = role === 'provider' ? providerLoc : customerLoc;
    const destination = role === 'provider' ? customerLoc : providerLoc;
    if (!origin || !destination) {
      Alert.alert('Missing locations', 'Origin or destination is not available.');
      return;
    }
    Linking.openURL(googleMapsDirectionsUrl(origin, destination));
  }

  if (permissionDenied) {
    return (
      <View style={[styles.center, { paddingTop: insets.top + 24 }]}>
        <Icon name="location-off" size={40} color={INK_SOFT} />
        <Text style={styles.msgTitle}>Location permission needed</Text>
        <Text style={styles.msgSub}>
          Enable location access in your device settings to use live tracking and navigation.
        </Text>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.backBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (starting) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={PINK} />
        <Text style={styles.msgSub}>Starting live location…</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={styles.map}
        initialRegion={{
          latitude: (providerLoc || customerLoc)?.latitude || 4.8156,
          longitude: (providerLoc || customerLoc)?.longitude || 7.0498,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        }}
      >
        {customerLoc && (
          <Marker coordinate={customerLoc} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
            <View style={styles.customerMarker}>
              <View style={styles.customerDot} />
            </View>
          </Marker>
        )}

        {providerLoc && (
          <Marker coordinate={providerLoc} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
            <View style={styles.providerMarker}>
              <Icon name="build" size={18} color="#fff" />
            </View>
          </Marker>
        )}

        {routeCoords && routeCoords.length > 1 && (
          <Polyline coordinates={routeCoords} strokeColor={PINK} strokeWidth={5} />
        )}
      </MapView>

      {/* Back button — kept clear of the status bar */}
      <TouchableOpacity
        style={[styles.floatBackBtn, { top: insets.top + 10 }]}
        onPress={() => navigation.goBack()}
      >
        <Icon name="arrow-back" size={22} color={INK} />
      </TouchableOpacity>

      {/* Bottom action bar — padded past the device nav bar / home indicator */}
      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 14 }]}>
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: active ? '#22C55E' : '#F59E0B' }]} />
          <Text style={styles.statusText}>
            {active ? 'Live tracking active' : error || 'Connecting…'}
          </Text>
        </View>

        <TouchableOpacity style={styles.navigateBtn} onPress={openInGoogleMaps}>
          <Icon name="navigation" size={20} color="#fff" />
          <Text style={styles.navigateBtnText}>Navigate in Google Maps</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  map: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  msgTitle: { fontSize: 16, fontWeight: '800', color: INK, marginTop: 8 },
  msgSub: { fontSize: 13, color: INK_SOFT, textAlign: 'center', marginTop: 4, lineHeight: 18 },
  backBtn: { marginTop: 16, backgroundColor: PINK, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 24 },
  backBtnText: { color: '#fff', fontWeight: '700' },

  floatBackBtn: {
    position: 'absolute',
    left: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },

  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 14,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 12.5, fontWeight: '600', color: INK_SOFT },

  navigateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PINK,
    borderRadius: 14,
    paddingVertical: 14,
  },
  navigateBtnText: { color: '#fff', fontWeight: '800', fontSize: 14.5 },

  customerMarker: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(47,111,237,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customerDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: BLUE, borderWidth: 2.5, borderColor: '#fff' },
  providerMarker: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: PINK,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#fff',
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
});