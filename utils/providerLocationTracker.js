// utils/providerLocationTracker.js
/**
 * Provider location tracker for live GPS updates.
 * 
 * Watches provider's location and uploads to Supabase provider_locations table.
 * Only active when provider has an accepted booking.
 */

import * as Location from 'expo-location';
import { supabase } from '../confi/supabase';

let locationWatcher = null;
let isTracking = false;
let currentProviderId = null;

/**
 * Request and validate location permissions.
 */
async function requestLocationPermissions() {
  try {
    const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
    
    if (foregroundStatus !== 'granted') {
      console.warn('Foreground location permission denied.');
      return false;
    }

    // Request background permission (Android)
    if (Platform.OS === 'android') {
      const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
      if (backgroundStatus !== 'granted') {
        console.warn('Background location permission denied (optional for Android).');
      }
    }

    return true;
  } catch (error) {
    console.error('Error requesting location permissions:', error);
    return false;
  }
}

/**
 * Start tracking provider's location.
 * 
 * @param {string} providerId - The provider's user ID
 * @returns {Promise<boolean>} - True if tracking started successfully
 */
export async function startProviderLocationTracking(providerId) {
  if (!providerId) {
    console.warn('No provider ID provided.');
    return false;
  }

  if (isTracking && currentProviderId === providerId) {
    console.log('Location tracking already active for this provider.');
    return true;
  }

  try {
    // Request permissions
    const hasPermission = await requestLocationPermissions();
    if (!hasPermission) {
      console.error('Location permissions not granted.');
      return false;
    }

    currentProviderId = providerId;

    // Stop previous watcher if any
    if (locationWatcher) {
      locationWatcher.remove();
      locationWatcher = null;
    }

    // Start watching position with sensible defaults
    locationWatcher = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.High,
        timeInterval: 3000, // Minimum 3 seconds between updates
        distanceInterval: 5, // Or when moved 5 meters
        mayShowUserSettingsDialog: false,
      },
      (position) => {
        uploadProviderLocation(providerId, position);
      }
    );

    isTracking = true;
    console.log(`✓ Provider location tracking started for ${providerId}`);
    return true;
  } catch (error) {
    console.error('Error starting location tracking:', error);
    isTracking = false;
    currentProviderId = null;
    return false;
  }
}

/**
 * Stop tracking provider's location.
 * Call when booking is completed, cancelled, or rejected.
 */
export async function stopProviderLocationTracking() {
  try {
    if (locationWatcher) {
      locationWatcher.remove();
      locationWatcher = null;
    }
    isTracking = false;
    currentProviderId = null;
    console.log('✓ Provider location tracking stopped.');
    return true;
  } catch (error) {
    console.error('Error stopping location tracking:', error);
    return false;
  }
}

/**
 * Upload current location to Supabase provider_locations table.
 * 
 * @private
 */
async function uploadProviderLocation(providerId, position) {
  try {
    const { latitude, longitude } = position.coords;
    const heading = position.coords.heading ?? null;
    const speed = position.coords.speed ?? null;
    const accuracy = position.coords.accuracy ?? null;

    const { error } = await supabase
      .from('provider_locations')
      .upsert(
        {
          provider_id: providerId,
          latitude,
          longitude,
          heading,
          speed,
          accuracy,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'provider_id' }
      );

    if (error) {
      console.warn('Error uploading provider location:', error.message);
    }
  } catch (error) {
    console.error('Error in uploadProviderLocation:', error);
  }
}

/**
 * Check if location tracking is currently active.
 */
export function isProviderTracking() {
  return isTracking;
}

/**
 * Get the current provider ID being tracked.
 */
export function getCurrentTrackedProviderId() {
  return currentProviderId;
}

export default {
  startProviderLocationTracking,
  stopProviderLocationTracking,
  isProviderTracking,
  getCurrentTrackedProviderId,
};