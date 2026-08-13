import { create } from 'zustand';
import * as Location from 'expo-location';
import { supabase } from '../confi/supabase';

export const useLocationStore = create((set, get) => ({
  // State
  userLocation: { lat: null, lng: null },
  locationAddress: 'Getting location...',
  locationScope: null,   // 'address' | 'lga' | null
  userLga: null,
  loadingLocation: false,
  locationError: null,

  // Actions
  setUserLocation: (location) => set({ userLocation: location }),
  setLocationAddress: (address) => set({ locationAddress: address }),
  setLocationScope: (scope) => set({ locationScope: scope }),
  setUserLga: (lga) => set({ userLga: lga }),
  setLoadingLocation: (loading) => set({ loadingLocation: loading }),
  setLocationError: (error) => set({ locationError: error }),

  // Load user location with better error handling
  loadUserLocation: async (userId) => {
    set({ loadingLocation: true, locationError: null });
    try {
      // First, try to load from user profile
      const { data: profile } = await supabase
        .from('profiles')
        .select('latitude, longitude, address, location_scope, lga, local_government_area, country, state')
        .eq('id', userId)
        .maybeSingle();

      // Normalise LGA: prefer explicit `lga` column, fall back to `local_government_area`
      const savedLga = profile?.lga || profile?.local_government_area || null;
      const savedScope = profile?.location_scope || null;

      if (profile?.latitude && profile?.longitude) {
        const location = { lat: profile.latitude, lng: profile.longitude };
        const label = savedScope === 'lga' && savedLga
          ? savedLga
          : (profile.address || `${profile.latitude.toFixed(4)}, ${profile.longitude.toFixed(4)}`);
        set({
          userLocation: location,
          locationAddress: label,
          locationScope: savedScope,
          userLga: savedLga,
          loadingLocation: false,
        });
        return location;
      }

      // If profile has LGA scope but no coordinates, use LGA mode
      if (savedScope === 'lga' && savedLga) {
        set({
          locationAddress: savedLga,
          locationScope: 'lga',
          userLga: savedLga,
          loadingLocation: false,
        });
        return { lat: null, lng: null };
      }

      // Check if location services are enabled on device
      try {
        const { locationServicesEnabled } = await Location.getProviderStatusAsync();
        
        if (!locationServicesEnabled) {
          console.warn('Location services disabled on device');
          set({
            locationAddress: 'Enable location services in device settings',
            loadingLocation: false,
            locationError: 'Location services disabled',
          });
          return { lat: null, lng: null };
        }
      } catch (statusError) {
        console.warn('Could not check location services status:', statusError.message);
        // Continue anyway, permissions check might work
      }

      // Request permission
      const { status } = await Location.requestForegroundPermissionsAsync();
      
      if (status !== 'granted') {
        console.warn('Location permission not granted:', status);
        set({
          locationAddress: 'Location permission required',
          loadingLocation: false,
          locationError: 'Permission denied',
        });
        return { lat: null, lng: null };
      }

      // Get current position with better timeout and error handling
      try {
        const location_data = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          timeout: 10000, // Increased timeout to 10 seconds
          maxAge: 600000, // Accept cached location up to 10 minutes old
        });

        const location = {
          lat: location_data.coords.latitude,
          lng: location_data.coords.longitude,
        };

        const formattedAddress = `${location_data.coords.latitude.toFixed(4)}, ${location_data.coords.longitude.toFixed(4)}`;
        set({
          userLocation: location,
          locationAddress: formattedAddress,
          loadingLocation: false,
        });

        // Save location to profile asynchronously (don't wait for it)
        supabase
          .from('profiles')
          .update({
            latitude: location_data.coords.latitude,
            longitude: location_data.coords.longitude,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId)
          .then(() => {
            console.log('Location saved to profile');
          })
          .catch((err) => {
            console.warn('Failed to save location to profile:', err.message);
          });

        return location;
      } catch (positionError) {
        console.error('getCurrentPositionAsync error:', positionError.message);

        // Fallback to last known position
        console.log('Attempting to use last known position...');
        try {
          const lastLocation = await Location.getLastKnownPositionAsync({
            maxAge: 600000, // Accept location up to 10 minutes old
          });
          
          if (lastLocation) {
            const location = {
              lat: lastLocation.coords.latitude,
              lng: lastLocation.coords.longitude,
            };
            set({
              userLocation: location,
              locationAddress: `${lastLocation.coords.latitude.toFixed(4)}, ${lastLocation.coords.longitude.toFixed(4)} (cached)`,
              loadingLocation: false,
            });
            console.log('Using last known location');
            return location;
          }
        } catch (fallbackError) {
          console.warn('Fallback location error:', fallbackError.message);
        }

        // If all location methods fail, allow app to continue with null coordinates
        set({
          locationAddress: 'Location unavailable - please enable location services',
          loadingLocation: false,
          locationError: positionError.message,
        });
        
        console.log('No location available, continuing with null coords');
        return { lat: null, lng: null };
      }
    } catch (error) {
      console.error('loadUserLocation error:', error.message);
      set({
        locationAddress: 'Unable to get location',
        loadingLocation: false,
        locationError: error.message,
      });
      return { lat: null, lng: null };
    }
  },

  // Update location address
  updateLocationAddress: (address) => set({ locationAddress: address }),

  // Reset
  reset: () => set({
    userLocation: { lat: null, lng: null },
    locationAddress: 'Getting location...',
    locationScope: null,
    userLga: null,
    locationError: null,
  }),
}));