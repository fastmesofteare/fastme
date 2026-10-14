// utils/ensureLocation.js
//
// Small helper for reading/fetching the user's device location.
//
// IMPORTANT: this file does NOT decide when to show the native OS
// permission popup for Home's flows. Home.js shows its own "Allow
// Fastme to use your location?" disclosure FIRST, and only once the
// user confirms that does Home.js itself call
// Location.requestForegroundPermissionsAsync() (the native popup) —
// that call lives in home.js now, not here. This file only exposes:
//
//  1. checkLocationPermission() — read-only, never shows a system
//     popup. Safe to call on screen focus/mount to decide whether to
//     auto-fetch or show a disclosure at all.
//
//  2. fetchCurrentLocation() — takes a one-time GPS fix + reverse-
//     geocodes it. Does NOT request permission and does NOT show any
//     popup — it assumes permission has already been settled (granted
//     either earlier, or by the caller just before calling this) and
//     simply returns an error if it hasn't been. This is what Home.js
//     calls after its own explicit permission request succeeds.
//
//  3. requestAndFetchLocation() — kept for MyRequests.js /
//     ReceivedRequests.js, which trigger the native permission popup
//     directly from their own "Enable Location" prompts (no separate
//     custom disclosure step there). Home.js no longer uses this —
//     see fetchCurrentLocation() above instead.
//
// This has no connection to country/state/LGA — that's CompleteProfile's
// job. This file only ever answers "what is the user's exact address
// right now," never the administrative country/state/LGA fields.
//
// This intentionally does NOT touch useLiveTrackingStore or write to
// bookings.*_live_* columns — that's still 100% owned by the
// "Live" button → LiveLocationScreen flow. This helper only answers
// "where is the current user, right now" so a screen can render a
// "you are here" pin without having to open the full live-tracking
// screen first.

import * as Location from 'expo-location';
import { reverseGeocodeCoordinates } from './geoapifyService';

/**
 * Read-only permission check — never triggers a system popup.
 * @returns {Promise<'granted'|'denied'|'undetermined'>}
 */
export async function checkLocationPermission() {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return status;
  } catch (err) {
    console.warn('[ensureLocation] checkLocationPermission error:', err?.message);
    return 'undetermined';
  }
}

/**
 * Takes a one-time position fix and reverse-geocodes it. Does NOT
 * request permission and never shows any popup (native or custom) —
 * the caller is responsible for making sure permission has already
 * been granted before calling this (Home.js does its own disclosure +
 * Location.requestForegroundPermissionsAsync() call before reaching
 * for this).
 *
 * @returns {Promise<{
 *   lat: number|null,
 *   lng: number|null,
 *   address: string|null,
 *   error: string|null
 * }>}
 */
export async function fetchCurrentLocation() {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') {
      return { lat: null, lng: null, address: null, error: 'Location permission is not granted.', reason: 'permission_denied' };
    }

    // Permission being granted only means the app is ALLOWED to ask —
    // it says nothing about whether the device's GPS/location services
    // are actually switched on. getCurrentPositionAsync() throws
    // "Current location is unavailable" when they're off, which reads
    // like a generic failure unless we check for it explicitly first.
    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      return {
        lat: null,
        lng: null,
        address: null,
        error: 'Location services are turned off on this device.',
        reason: 'services_disabled',
      };
    }

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
      timeout: 10000,
    });

    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const address = (await reverseGeocodeCoordinates(lat, lng)) || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    return { lat, lng, address, error: null, reason: null };
  } catch (err) {
    console.warn('[ensureLocation] fetchCurrentLocation error:', err?.message);

    // Some devices only surface the "services disabled" state by
    // throwing from getCurrentPositionAsync rather than failing the
    // hasServicesEnabledAsync() check above — catch that phrasing here
    // too so the caller still gets an actionable reason either way.
    const looksLikeServicesDisabled = /location services|unavailable/i.test(err?.message || '');

    return {
      lat: null,
      lng: null,
      address: null,
      error: err?.message || 'Location error',
      reason: looksLikeServicesDisabled ? 'services_disabled' : 'unknown',
    };
  }
}

/**
 * Requests permission (shows the system popup only if the user hasn't
 * been asked before) and, if granted, takes a one-time position fix and
 * reverse-geocodes it. Kept for MyRequests.js / ReceivedRequests.js —
 * see the file header above. Home.js uses checkLocationPermission() +
 * its own permission request + fetchCurrentLocation() instead, so its
 * custom disclosure always shows before the native popup.
 *
 * @returns {Promise<{
 *   granted: boolean,
 *   deniedPreviously: boolean, // true if status was already 'denied' before this call
 *   lat: number|null,
 *   lng: number|null,
 *   address: string|null,
 *   error: string|null
 * }>}
 */
export async function requestAndFetchLocation() {
  try {
    const before = await Location.getForegroundPermissionsAsync();
    const deniedPreviously = before.status === 'denied' && before.canAskAgain === false;

    let status = before.status;
    if (status !== 'granted') {
      const req = await Location.requestForegroundPermissionsAsync();
      status = req.status;
    }

    if (status !== 'granted') {
      return { granted: false, deniedPreviously, lat: null, lng: null, address: null, error: null };
    }

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
      timeout: 10000,
    });

    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const address = (await reverseGeocodeCoordinates(lat, lng)) || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    return { granted: true, deniedPreviously: false, lat, lng, address, error: null };
  } catch (err) {
    console.warn('[ensureLocation] requestAndFetchLocation error:', err?.message);
    return { granted: false, deniedPreviously: false, lat: null, lng: null, address: null, error: err?.message || 'Location error' };
  }
}