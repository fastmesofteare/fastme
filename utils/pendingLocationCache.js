import AsyncStorage from '@react-native-async-storage/async-storage';

// utils/pendingLocationCache.js
//
// Holds an address the user has typed/picked (e.g. via "Use My Current
// Location" or the map picker) but hasn't pressed "Confirm Location" on
// yet. Without this, closing the app before confirming loses the pick
// entirely and the screen resets to "No address selected yet".
//
// The pick is kept for 24 hours. If it's never confirmed (saved to the
// profile) within that window, it's treated as abandoned and cleared out
// automatically the next time it's read — it does not persist forever.

const PENDING_ADDRESS_KEY = 'fastme_pending_address';
const PENDING_ADDRESS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Call this as soon as the user has a candidate address (lat/lng +
 * formatted string) — before it's confirmed/saved.
 */
export async function savePendingAddress({ lat, lng, address }) {
  try {
    const payload = { lat, lng, address, savedAt: Date.now() };
    await AsyncStorage.setItem(PENDING_ADDRESS_KEY, JSON.stringify(payload));
    return payload;
  } catch (err) {
    console.warn('[pendingLocationCache] savePendingAddress error:', err?.message);
    return null;
  }
}

/**
 * Returns the pending address, or null if there isn't one or it's older
 * than 24 hours (in which case it's removed as a side effect).
 */
export async function getPendingAddress() {
  try {
    const raw = await AsyncStorage.getItem(PENDING_ADDRESS_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    const age = Date.now() - (parsed?.savedAt || 0);

    if (!parsed?.savedAt || age > PENDING_ADDRESS_TTL_MS) {
      await AsyncStorage.removeItem(PENDING_ADDRESS_KEY);
      return null;
    }

    return parsed;
  } catch (err) {
    console.warn('[pendingLocationCache] getPendingAddress error:', err?.message);
    return null;
  }
}

/**
 * Call this once the address has been confirmed and saved (e.g. right
 * after saveLocationToSupabase succeeds) — the pending copy is no longer
 * needed once there's a real saved location.
 */
export async function clearPendingAddress() {
  try {
    await AsyncStorage.removeItem(PENDING_ADDRESS_KEY);
  } catch (err) {
    console.warn('[pendingLocationCache] clearPendingAddress error:', err?.message);
  }
}