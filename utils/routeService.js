import AsyncStorage from '@react-native-async-storage/async-storage';

const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';
const CACHE_PREFIX = 'fastme_route_cache_';
const CACHE_TTL_MS = 60 * 1000; // 1 minute — road route doesn't need to be
                                 // refetched on every single GPS tick.
const MIN_MOVE_METERS = 40;     // don't refetch for tiny GPS jitter

function round(n) {
  return Math.round(n * 1e5) / 1e5; // ~1m precision, keeps cache keys stable
}

function cacheKey(origin, destination) {
  return `${CACHE_PREFIX}${round(origin.latitude)},${round(origin.longitude)}_${round(
    destination.latitude
  )},${round(destination.longitude)}`;
}

function distanceMeters(a, b) {
  if (!a || !b) return Infinity;
  const R = 6371000;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) *
      Math.cos((b.latitude * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

const lastFetchRef = { origin: null, destination: null, coords: null, at: 0 };

/**
 * Returns an array of {latitude, longitude} following the road network.
 * Safe to call frequently — it throttles/caches internally.
 */
export async function fetchRoadRoute(origin, destination) {
  if (!origin?.latitude || !destination?.latitude) return lastFetchRef.coords || [];

  // Skip refetch if neither point moved meaningfully and we fetched recently.
  const movedO = distanceMeters(origin, lastFetchRef.origin);
  const movedD = distanceMeters(destination, lastFetchRef.destination);
  const fresh = Date.now() - lastFetchRef.at < CACHE_TTL_MS;
  if (fresh && movedO < MIN_MOVE_METERS && movedD < MIN_MOVE_METERS && lastFetchRef.coords) {
    return lastFetchRef.coords;
  }

  const key = cacheKey(origin, destination);

  try {
    const cachedRaw = await AsyncStorage.getItem(key);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (Date.now() - cached.at < CACHE_TTL_MS) {
        lastFetchRef.origin = origin;
        lastFetchRef.destination = destination;
        lastFetchRef.coords = cached.coords;
        lastFetchRef.at = Date.now();
        return cached.coords;
      }
    }
  } catch (e) {
    // ignore cache read errors, just fetch fresh
  }

  try {
    const url = `${OSRM_BASE}/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const json = await res.json();

    const coords = json?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) throw new Error('No route geometry');

    const routeCoords = coords.map(([lng, lat]) => ({ latitude: lat, longitude: lng }));

    lastFetchRef.origin = origin;
    lastFetchRef.destination = destination;
    lastFetchRef.coords = routeCoords;
    lastFetchRef.at = Date.now();

    AsyncStorage.setItem(key, JSON.stringify({ coords: routeCoords, at: Date.now() })).catch(() => {});

    return routeCoords;
  } catch (err) {
    // Do NOT fall back to a straight line — keep whatever route we last
    // successfully drew. If we've never had one, return [] and let the
    // caller render markers with no polyline rather than a fake straight line.
    console.warn('fetchRoadRoute: OSRM request failed, keeping last known route:', err.message);
    return lastFetchRef.coords || [];
  }
}

/** Builds a Google Maps turn-by-turn navigation URL (works iOS + Android, no native scheme needed). */
export function googleMapsDirectionsUrl(origin, destination) {
  return `https://www.google.com/maps/dir/?api=1&origin=${origin.latitude},${origin.longitude}&destination=${destination.latitude},${destination.longitude}&travelmode=driving`;
}