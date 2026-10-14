import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  View,
  StyleSheet,
  TouchableOpacity,
  Text,
  Alert,
  Linking,
  Image,
} from "react-native";

import MapView, {
  Marker,
  Polyline,
  AnimatedRegion,
} from "react-native-maps";

import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { supabase } from "../confi/supabase";

// ============================================================
// CONSTANTS & HELPERS
// ============================================================

const OSRM_ROUTE_BASE_URL = "https://router.project-osrm.org/route/v1/driving";

const DEFAULT_CUSTOMER_LOCATION = {
  latitude: 4.8156,
  longitude: 7.0498,
};

const DEFAULT_PROVIDER_LOCATION = {
  latitude: 4.8231,
  longitude: 7.0520,
};

const MIN_MOVEMENT_METERS = 1.5;
const TELEPORT_DISTANCE_METERS = 2500;
const MIN_ANIMATION_DURATION = 350;
const MAX_ANIMATION_DURATION = 4500;
const MS_PER_METER = 2.5;
const CAMERA_UPDATE_INTERVAL = 1800;

function calculateDistanceInMeters(first, second) {
  if (
    !first ||
    !second ||
    !Number.isFinite(Number(first.latitude)) ||
    !Number.isFinite(Number(first.longitude)) ||
    !Number.isFinite(Number(second.latitude)) ||
    !Number.isFinite(Number(second.longitude))
  ) {
    return 0;
  }

  const R = 6371000;
  const lat1 = (Number(first.latitude) * Math.PI) / 180;
  const lat2 = (Number(second.latitude) * Math.PI) / 180;
  const deltaLat = ((Number(second.latitude) - Number(first.latitude)) * Math.PI) / 180;
  const deltaLng = ((Number(second.longitude) - Number(first.longitude)) * Math.PI) / 180;

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function calculateBearing(start, end) {
  if (
    !start ||
    !end ||
    !Number.isFinite(Number(start.latitude)) ||
    !Number.isFinite(Number(start.longitude)) ||
    !Number.isFinite(Number(end.latitude)) ||
    !Number.isFinite(Number(end.longitude))
  ) {
    return 0;
  }

  const startLat = (Number(start.latitude) * Math.PI) / 180;
  const startLng = (Number(start.longitude) * Math.PI) / 180;
  const endLat = (Number(end.latitude) * Math.PI) / 180;
  const endLng = (Number(end.longitude) * Math.PI) / 180;

  const deltaLng = endLng - startLng;
  const y = Math.sin(deltaLng) * Math.cos(endLat);
  const x =
    Math.cos(startLat) * Math.sin(endLat) -
    Math.sin(startLat) * Math.cos(endLat) * Math.cos(deltaLng);

  return (((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
}

function getShortestAngle(from, to) {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

function interpolateHeading(from, to, progress) {
  const difference = getShortestAngle(from, to);
  return ((from + difference * progress + 360) % 360);
}

function easeInOutCubic(value) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function lerp(start, end, progress) {
  return start + (end - start) * progress;
}

function interpolatePosition(start, end, progress) {
  return {
    latitude: lerp(start.latitude, end.latitude, progress),
    longitude: lerp(start.longitude, end.longitude, progress),
  };
}

function decodePolyline(encoded, precision = 5) {
  if (!encoded || typeof encoded !== "string") return [];

  const coordinates = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  const factor = Math.pow(10, precision);

  try {
    while (index < encoded.length) {
      let shift = 0;
      let result = 0;
      let byte;

      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);

      const deltaLatitude = result & 1 ? ~(result >> 1) : result >> 1;
      latitude += deltaLatitude;

      shift = 0;
      result = 0;

      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);

      const deltaLongitude = result & 1 ? ~(result >> 1) : result >> 1;
      longitude += deltaLongitude;

      coordinates.push({
        latitude: latitude / factor,
        longitude: longitude / factor,
      });
    }
  } catch {
    return [];
  }

  return coordinates;
}

function decodePolylineAdaptive(encoded, origin, destination) {
  if (!encoded) return [];

  const precisions = [5, 6];
  for (const precision of precisions) {
    try {
      const points = decodePolyline(encoded, precision);
      if (points.length < 2) continue;

      const first = points[0];
      const last = points[points.length - 1];

      const startDistance = calculateDistanceInMeters(first, origin);
      const endDistance = calculateDistanceInMeters(last, destination);

      if (startDistance < 5000 && endDistance < 5000) {
        return points;
      }
    } catch {
      // ignore
    }
  }

  return decodePolyline(encoded, 5);
}

function normalizeLocation(location, fallback) {
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);

  if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return { latitude, longitude };
  }

  return { ...fallback };
}

// ============================================================
// MAIN COMPONENT
// ============================================================

export default function BookingMap({ booking, currentRole = "booker" }) {
  const mapRef = useRef(null);

  // Floating panel toggle states
  const [isCardExpanded, setIsCardExpanded] = useState(true);
  const [isActionsExpanded, setIsActionsExpanded] = useState(true);

  // Checks both "booker" and "customer" so MyRequests.js resolves correctly
  const isBooker = currentRole === "booker" || currentRole === "customer";

  const targetName = isBooker
    ? booking?.provider?.full_name || booking?.provider_name || "Provider"
    : booking?.customer?.full_name || booking?.customer_name || "Booker";

  const targetAvatar = isBooker
    ? booking?.provider?.avatar_url
    : booking?.customer?.avatar_url;

  // Uses provider address for the customer view, avoiding fallback to the customer's own address
  const targetAddress = isBooker
    ? booking?.provider?.address || booking?.provider_address || "Provider location active"
    : booking?.customer?.address || booking?.customer_address || booking?.user_address || booking?.address || "Address not specified";

  // CUSTOMER LOCATION
  const customerLoc = useMemo(
    () =>
      normalizeLocation(
        {
          latitude:
            booking?.customer?.latitude ??
            booking?.customer_latitude ??
            booking?.user_latitude,
          longitude:
            booking?.customer?.longitude ??
            booking?.customer_longitude ??
            booking?.user_longitude,
        },
        DEFAULT_CUSTOMER_LOCATION
      ),
    [
      booking?.customer?.latitude,
      booking?.customer?.longitude,
      booking?.customer_latitude,
      booking?.customer_longitude,
      booking?.user_latitude,
      booking?.user_longitude,
    ]
  );

  // PROVIDER LOCATION
  const providerLoc = useMemo(
    () =>
      normalizeLocation(
        {
          latitude: booking?.provider?.latitude ?? booking?.provider_latitude,
          longitude: booking?.provider?.longitude ?? booking?.provider_longitude,
        },
        DEFAULT_PROVIDER_LOCATION
      ),
    [
      booking?.provider?.latitude,
      booking?.provider?.longitude,
      booking?.provider_latitude,
      booking?.provider_longitude,
    ]
  );

  const isArrived = useMemo(
    () => booking?.status === "arrived" || booking?.arrived === true,
    [booking?.status, booking?.arrived]
  );

  const providerAnimatedRegion = useRef(
    new AnimatedRegion({
      latitude: providerLoc.latitude,
      longitude: providerLoc.longitude,
      latitudeDelta: 0.005,
      longitudeDelta: 0.005,
    })
  ).current;

  const displayedPositionRef = useRef({ ...providerLoc });
  const gpsPositionRef = useRef({ ...providerLoc });

  const displayedHeadingRef = useRef(0);
  const targetHeadingRef = useRef(0);
  const [providerHeading, setProviderHeading] = useState(0);

  const animationFrameRef = useRef(null);
  const animationTokenRef = useRef(0);
  const latestTargetRef = useRef(null);
  const isAnimatingRef = useRef(false);

  const mountedRef = useRef(true);
  const lastCameraUpdateRef = useRef(0);
  const userInteractedWithMapRef = useRef(false);
  const initialCameraDoneRef = useRef(false);

  const [routeCoordinates, setRouteCoordinates] = useState([]);
  const [distanceText, setDistanceText] = useState("");
  const [etaMinutes, setEtaMinutes] = useState(0);

  const [customerTracks, setCustomerTracks] = useState(true);
  const [providerTracks, setProviderTracks] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setCustomerTracks(false);
      setProviderTracks(false);
    }, 1000);

    return () => clearTimeout(t);
  }, []);

  const updateDistanceText = useCallback(
    (position) => {
      const distance = calculateDistanceInMeters(position, customerLoc);
      let text = distance < 1000 ? `${Math.round(distance)} m away` : `${(distance / 1000).toFixed(1)} km away`;
      setDistanceText(text);

      const estimatedMins = Math.max(1, Math.round(distance / 500));
      setEtaMinutes(estimatedMins);
    },
    [customerLoc]
  );

  const statusSubtitle = useMemo(() => {
    if (isArrived) return "Arrived";
    const etaText = etaMinutes > 0 ? ` • ~${etaMinutes} mins` : "";
    return isBooker ? `On the way${etaText}` : `On your way${etaText}`;
  }, [isArrived, etaMinutes, isBooker]);

  const setMarkerPosition = useCallback(
    (position) => {
      if (!mountedRef.current) return;
      try {
        providerAnimatedRegion.setValue(position);
      } catch {
        // ignore
      }
    },
    [providerAnimatedRegion]
  );

  const cancelAnimation = useCallback(() => {
    animationTokenRef.current += 1;
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    isAnimatingRef.current = false;
  }, []);

  const updateCamera = useCallback(
    (providerPosition, force = false) => {
      if (!mapRef.current) return;
      if (userInteractedWithMapRef.current && !force) return;

      const now = Date.now();
      if (!force && now - lastCameraUpdateRef.current < CAMERA_UPDATE_INTERVAL) return;
      lastCameraUpdateRef.current = now;

      const centerLatitude = (providerPosition.latitude + customerLoc.latitude) / 2;
      const centerLongitude = (providerPosition.longitude + customerLoc.longitude) / 2;

      const latitudeDifference = Math.abs(providerPosition.latitude - customerLoc.latitude);
      const longitudeDifference = Math.abs(providerPosition.longitude - customerLoc.longitude);

      const latDelta = Math.max(0.005, latitudeDifference * 2.2 + 0.005);
      const lngDelta = Math.max(0.005, longitudeDifference * 2.2 + 0.005);

      try {
        mapRef.current.animateToRegion(
          {
            latitude: centerLatitude,
            longitude: centerLongitude,
            latitudeDelta: latDelta,
            longitudeDelta: lngDelta,
          },
          force ? 450 : 850
        );
      } catch {
        // ignore
      }
    },
    [customerLoc]
  );

  const animateToLatestTarget = useCallback(() => {
    if (!mountedRef.current) return;
    if (isAnimatingRef.current) return;

    const target = latestTargetRef.current;
    if (!target) return;
    latestTargetRef.current = null;

    const start = { ...displayedPositionRef.current };
    const end = { latitude: Number(target.latitude), longitude: Number(target.longitude) };

    const distance = calculateDistanceInMeters(start, end);

    if (distance < MIN_MOVEMENT_METERS) {
      displayedPositionRef.current = end;
      setMarkerPosition(end);
      updateDistanceText(end);
      return;
    }

    if (distance > TELEPORT_DISTANCE_METERS) {
      displayedPositionRef.current = end;
      gpsPositionRef.current = end;
      setMarkerPosition(end);
      updateDistanceText(end);

      const heading = calculateBearing(start, end);
      displayedHeadingRef.current = heading;
      targetHeadingRef.current = heading;
      setProviderHeading(Math.round(heading));
      updateCamera(end);
      return;
    }

    let targetHeading = calculateBearing(start, end);
    if (distance < 4) {
      targetHeading = displayedHeadingRef.current;
    }

    targetHeadingRef.current = targetHeading;
    const startHeading = displayedHeadingRef.current;

    let duration = distance * MS_PER_METER;
    duration = Math.max(MIN_ANIMATION_DURATION, Math.min(MAX_ANIMATION_DURATION, duration));

    isAnimatingRef.current = true;
    const animationToken = ++animationTokenRef.current;
    const startedAt = Date.now();
    let lastHeadingStateUpdate = 0;

    const step = () => {
      if (!mountedRef.current || animationToken !== animationTokenRef.current) return;

      const elapsed = Date.now() - startedAt;
      const rawProgress = Math.min(1, elapsed / duration);
      const progress = easeInOutCubic(rawProgress);

      const position = interpolatePosition(start, end, progress);
      displayedPositionRef.current = position;
      setMarkerPosition(position);

      const heading = interpolateHeading(startHeading, targetHeading, progress);
      displayedHeadingRef.current = heading;

      if (Date.now() - lastHeadingStateUpdate > 100) {
        lastHeadingStateUpdate = Date.now();
        setProviderHeading(Math.round(heading));
      }

      if (rawProgress > 0.55 && rawProgress < 1) {
        updateCamera(position);
      }

      if (rawProgress === 1 || Math.floor(elapsed / 1000) !== Math.floor((elapsed - 16) / 1000)) {
        updateDistanceText(position);
      }

      if (rawProgress < 1) {
        animationFrameRef.current = requestAnimationFrame(step);
        return;
      }

      displayedPositionRef.current = end;
      displayedHeadingRef.current = targetHeading;
      setMarkerPosition(end);
      setProviderHeading(Math.round(targetHeading));
      updateDistanceText(end);
      isAnimatingRef.current = false;
      animationFrameRef.current = null;

      if (latestTargetRef.current) {
        animateToLatestTarget();
      }
    };

    animationFrameRef.current = requestAnimationFrame(step);
  }, [setMarkerPosition, updateCamera, updateDistanceText]);

  const pushProviderLocation = useCallback(
    (location) => {
      if (!location) return;
      const latitude = Number(location.latitude);
      const longitude = Number(location.longitude);

      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

      const target = { latitude, longitude };
      const previousGps = gpsPositionRef.current;
      const movement = calculateDistanceInMeters(previousGps, target);

      if (movement < MIN_MOVEMENT_METERS) return;

      gpsPositionRef.current = target;
      latestTargetRef.current = target;

      if (!isAnimatingRef.current) {
        animateToLatestTarget();
      }
    },
    [animateToLatestTarget]
  );

  useEffect(() => {
    mountedRef.current = true;
    cancelAnimation();

    displayedPositionRef.current = { ...providerLoc };
    gpsPositionRef.current = { ...providerLoc };
    latestTargetRef.current = null;

    const initialHeading = calculateBearing(providerLoc, customerLoc);
    displayedHeadingRef.current = initialHeading;
    targetHeadingRef.current = initialHeading;
    setProviderHeading(Math.round(initialHeading));

    try {
      providerAnimatedRegion.setValue(providerLoc);
    } catch {
      // ignore
    }

    updateDistanceText(providerLoc);

    return () => {
      mountedRef.current = false;
      cancelAnimation();
    };
  }, [
    providerLoc.latitude,
    providerLoc.longitude,
    customerLoc.latitude,
    customerLoc.longitude,
    cancelAnimation,
    providerAnimatedRegion,
    updateDistanceText,
  ]);

  const fetchStreetRoute = useCallback(async (origin, destination, isCancelled) => {
    if (!origin || !destination) return;

    try {
      const url =
        `${OSRM_ROUTE_BASE_URL}/${origin.longitude},${origin.latitude};` +
        `${destination.longitude},${destination.latitude}` +
        `?overview=full&geometries=polyline&steps=false`;

      const response = await fetch(url);
      if (!response.ok) throw new Error(`OSRM request failed (${response.status})`);

      const json = await response.json();
      const encodedPolyline = json?.routes?.[0]?.geometry;

      if (isCancelled && isCancelled()) return;

      if (encodedPolyline) {
        const decoded = decodePolylineAdaptive(encodedPolyline, origin, destination);
        if (decoded.length >= 2) {
          setRouteCoordinates(decoded);
          return;
        }
      }

      setRouteCoordinates([origin, destination]);
    } catch (error) {
      if (isCancelled && isCancelled()) return;
      setRouteCoordinates([origin, destination]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchStreetRoute(providerLoc, customerLoc, () => cancelled);

    return () => {
      cancelled = true;
    };
  }, [
    providerLoc.latitude,
    providerLoc.longitude,
    customerLoc.latitude,
    customerLoc.longitude,
    fetchStreetRoute,
  ]);

  useEffect(() => {
    const providerId = booking?.provider_id || booking?.provider?.id;
    if (!providerId) return;

    const channel = supabase
      .channel(`booking-provider-${providerId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${providerId}` },
        (payload) => {
          const latitude = Number(payload?.new?.latitude);
          const longitude = Number(payload?.new?.longitude);
          if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
            pushProviderLocation({ latitude, longitude });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [booking?.provider_id, booking?.provider?.id, pushProviderLocation]);

  const handleMapReady = useCallback(() => {
    if (initialCameraDoneRef.current) return;
    initialCameraDoneRef.current = true;

    setTimeout(() => {
      if (!mapRef.current) return;
      try {
        mapRef.current.fitToCoordinates([displayedPositionRef.current, customerLoc], {
          edgePadding: { top: 120, right: 55, bottom: 180, left: 55 },
          animated: true,
        });
      } catch {
        try {
          mapRef.current.animateToRegion(
            { latitude: customerLoc.latitude, longitude: customerLoc.longitude, latitudeDelta: 0.015, longitudeDelta: 0.015 },
            500
          );
        } catch {
          // ignore
        }
      }
    }, 250);
  }, [customerLoc]);

  const handleMapInteraction = useCallback(() => {
    userInteractedWithMapRef.current = true;
  }, []);

  const recenterMap = useCallback(() => {
    if (!mapRef.current) return;
    userInteractedWithMapRef.current = false;

    try {
      mapRef.current.fitToCoordinates([displayedPositionRef.current, customerLoc], {
        edgePadding: { top: 120, right: 55, bottom: 180, left: 55 },
        animated: true,
      });
    } catch {
      updateCamera(displayedPositionRef.current, true);
    }
  }, [customerLoc, updateCamera]);

  const openExternalMaps = useCallback(() => {
    const target = isBooker ? displayedPositionRef.current : customerLoc;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${target.latitude},${target.longitude}`;
    Linking.openURL(url).catch(() => {
      Alert.alert("Error", "Unable to open Google Maps.");
    });
  }, [isBooker, customerLoc]);

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={{
          latitude: customerLoc.latitude,
          longitude: customerLoc.longitude,
          latitudeDelta: 0.015,
          longitudeDelta: 0.015,
        }}
        showsUserLocation={false}
        showsMyLocationButton={false}
        showsCompass={false}
        rotateEnabled={true}
        pitchEnabled={false}
        toolbarEnabled={false}
        onMapReady={handleMapReady}
        onPanDrag={handleMapInteraction}
        onTouchStart={handleMapInteraction}
      >
        {/* STREET ROUTE POLYLINE */}
        {routeCoordinates.length > 1 && (
          <Polyline
            coordinates={routeCoordinates}
            strokeColor="#E546B3"
            strokeWidth={5}
            lineCap="round"
            lineJoin="round"
            geodesic={true}
            zIndex={1}
          />
        )}

        {/* CUSTOMER MARKER */}
        <Marker
          coordinate={customerLoc}
          tracksViewChanges={customerTracks}
          anchor={{ x: 0.5, y: 0.45 }}
          zIndex={20}
        >
          <View style={styles.customerMarker}>
            <View style={styles.customerGlowLarge} />
            <View style={styles.customerGlowMedium} />
            <View style={styles.customerAvatar}>
              <Ionicons name={isArrived ? "location" : "person"} size={18} color="#E546B3" />
            </View>
          </View>
        </Marker>

        {/* PROVIDER MARKER */}
        <Marker.Animated
          coordinate={providerAnimatedRegion}
          rotation={providerHeading}
          flat={true}
          anchor={{ x: 0.5, y: 0.45 }}
          tracksViewChanges={providerTracks}
          zIndex={30}
        >
          <View style={styles.providerMarker}>
            <View style={styles.providerGlowLarge} />
            <View style={styles.providerGlowMedium} />
            <View style={styles.providerAvatar}>
              <Ionicons name="construct" size={17} color="#E546B3" />
            </View>
          </View>
        </Marker.Animated>
      </MapView>

      {/* FLOATING PROFILE CARD (TOP RIGHT) */}
      <View style={styles.floatingTopRight}>
        {isCardExpanded ? (
          <View style={styles.userCard}>
            <View style={styles.cardHeader}>
              <Image
                source={{
                  uri:
                    targetAvatar ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(
                      targetName
                    )}&background=E546B3&color=fff`,
                }}
                style={styles.avatarImage}
              />
              <View style={styles.userInfo}>
                <Text style={styles.userName} numberOfLines={1}>
                  {targetName}
                </Text>
                <Text style={styles.userStatusText} numberOfLines={1}>
                  {statusSubtitle}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsCardExpanded(false)}
                style={styles.toggleBtn}
              >
                <MaterialCommunityIcons name="chevron-up" size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <View style={styles.addressRow}>
              <MaterialCommunityIcons name="map-marker-outline" size={14} color="#E546B3" />
              <Text style={styles.addressText} numberOfLines={2}>
                {targetAddress}
              </Text>
            </View>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.miniCardToggle}
            onPress={() => setIsCardExpanded(true)}
            activeOpacity={0.8}
          >
            <Image
              source={{
                uri:
                  targetAvatar ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(
                    targetName
                  )}&background=E546B3&color=fff`,
              }}
              style={styles.avatarImageMini}
            />
            <MaterialCommunityIcons name="chevron-down" size={18} color="#1F2937" />
          </TouchableOpacity>
        )}
      </View>

      {/* FLOATING MAP CONTROLS PANEL (CENTER LEFT) */}
      <View style={styles.floatingCenterLeft}>
        {isActionsExpanded ? (
          <View style={styles.actionCard}>
            <View style={styles.actionHeader}>
              <Text style={styles.actionTitle}>Map Controls</Text>
              <TouchableOpacity
                onPress={() => setIsActionsExpanded(false)}
                style={styles.toggleBtn}
              >
                <MaterialCommunityIcons name="chevron-left" size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.actionBtn}
              activeOpacity={0.8}
              onPress={recenterMap}
            >
              <Ionicons name="navigate" size={16} color="#FFFFFF" />
              <Text style={styles.actionBtnText}>Recenter</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionBtn, styles.mapsBtn]}
              activeOpacity={0.8}
              onPress={openExternalMaps}
            >
              <Ionicons name="map" size={16} color="#E546B3" />
              <Text style={styles.mapsBtnText}>External Maps</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.miniActionToggle}
            onPress={() => setIsActionsExpanded(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="navigate" size={18} color="#E546B3" />
            <MaterialCommunityIcons name="chevron-right" size={18} color="#1F2937" />
          </TouchableOpacity>
        )}
      </View>

      {/* DISTANCE PILL */}
      {!!distanceText && (
        <View style={styles.distancePill}>
          <View style={styles.distanceIcon}>
            <Ionicons name="location" size={14} color="#E546B3" />
          </View>
          <Text style={styles.distanceText}>{distanceText}</Text>
        </View>
      )}
    </View>
  );
}

// ============================================================
// STYLES
// ============================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: "100%",
    height: "100%",
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#F4F4F4",
  },
  map: {
    flex: 1,
    width: "100%",
    height: "100%",
  },

  // FLOATING PROFILE CARD (TOP RIGHT)
  floatingTopRight: {
    position: "absolute",
    top: 16,
    right: 16,
    zIndex: 99,
  },
  userCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 10,
    width: 210,
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  avatarImage: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: "#E546B3",
  },
  avatarImageMini: {
    width: 28,
    height: 28,
    borderRadius: 14,
    marginRight: 4,
  },
  userInfo: {
    flex: 1,
    marginLeft: 8,
  },
  userName: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1F2937",
  },
  userStatusText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#E546B3",
  },
  toggleBtn: {
    padding: 2,
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  addressText: {
    fontSize: 10,
    color: "#4B5563",
    marginLeft: 4,
    flex: 1,
  },
  miniCardToggle: {
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    padding: 6,
    borderRadius: 20,
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
  },

  // FLOATING ACTION CONTROL PANEL (CENTER LEFT)
  floatingCenterLeft: {
    position: "absolute",
    top: "38%",
    left: 16,
    transform: [{ translateY: -40 }],
    zIndex: 99,
  },
  actionCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 8,
    width: 135,
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  actionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  actionTitle: {
    fontSize: 10,
    fontWeight: "700",
    color: "#6B7280",
  },
  actionBtn: {
    backgroundColor: "#E546B3",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 7,
    borderRadius: 8,
    marginBottom: 6,
  },
  actionBtnText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "600",
    marginLeft: 4,
  },
  mapsBtn: {
    backgroundColor: "#FFF0F8",
    borderWidth: 1,
    borderColor: "#E546B3",
    marginBottom: 0,
  },
  mapsBtnText: {
    color: "#E546B3",
    fontSize: 11,
    fontWeight: "600",
    marginLeft: 4,
  },
  miniActionToggle: {
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    padding: 8,
    borderRadius: 20,
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
  },

  // DISTANCE PILL
  distancePill: {
    position: "absolute",
    right: 18,
    bottom: 24,
    minHeight: 46,
    paddingLeft: 8,
    paddingRight: 15,
    borderRadius: 24,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    elevation: 7,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 7,
  },
  distanceIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(229,70,179,0.10)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 7,
  },
  distanceText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#E546B3",
    letterSpacing: 0.1,
  },

  // CUSTOMER MARKER
  customerMarker: {
    width: 72,
    height: 72,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  customerGlowLarge: {
    position: "absolute",
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "rgba(229,70,179,0.12)",
  },
  customerGlowMedium: {
    position: "absolute",
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(229,70,179,0.20)",
  },
  customerAvatar: {
    width: 31,
    height: 31,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderColor: "#E546B3",
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
    shadowColor: "#E546B3",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
  },

  // PROVIDER MARKER
  providerMarker: {
    width: 76,
    height: 76,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  providerGlowLarge: {
    position: "absolute",
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(229,70,179,0.10)",
  },
  providerGlowMedium: {
    position: "absolute",
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(229,70,179,0.18)",
  },
  providerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderColor: "#E546B3",
    alignItems: "center",
    justifyContent: "center",
    elevation: 8,
    shadowColor: "#E546B3",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.32,
    shadowRadius: 7,
  },
});