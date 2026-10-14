import { create } from 'zustand';
import * as Location from 'expo-location';
import { supabase } from '../confi/supabase';
import {
  fetchAutocompleteSuggestions,
  reverseGeocodeCoordinates,
  formatAddress,
} from '../utils/geoapifyService';

export const useLocationStore = create((set, get) => ({
  userLocation: { lat: null, lng: null },
  locationAddress: 'Getting location...',
  loadingLocation: false,
  locationError: null,
  suggestions: [],
  suggestionsLoading: false,
  watchLocation: null,

  startLiveLocationTracking: async (userId) => {
    if (!userId) return;

    const { watchLocation } = get();
    if (watchLocation) {
      watchLocation.remove();
    }

    try {
      const watcher = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 5000,
          distanceInterval: 10,
        },
        async (location) => {
          const { latitude: lat, longitude: lng } = location.coords;

          const current = get().userLocation;
          const distance =
            get().calculateDistance?.(current?.lat, current?.lng, lat, lng) || 0;

          // UI-only update — do NOT write service location to profiles here
          if (distance > 8 || !current?.lat) {
            set({ userLocation: { lat, lng } });

            const formattedAddress = await reverseGeocodeCoordinates(lat, lng);
            if (formattedAddress) {
              set({ locationAddress: formattedAddress });
            }
            console.log(' Live location updated:', lat, lng);
          }
        }
      );

      set({ watchLocation: watcher });
      console.log('✅ Live location tracking started');
    } catch (err) {
      console.error('Failed to start live tracking:', err);
    }
  },

  stopLiveLocationTracking: () => {
    const { watchLocation } = get();
    if (watchLocation) {
      watchLocation.remove();
      set({ watchLocation: null });
    }
  },

  setUserLocation: (location) => set({ userLocation: location }),
  setLocationAddress: (address) => set({ locationAddress: address }),
  setLoadingLocation: (loading) => set({ loadingLocation: loading }),
  setLocationError: (error) => set({ locationError: error }),

  // Device GPS for UI only — does NOT write latitude/longitude to profiles
  loadUserLocation: async (userId) => {
    set({ loadingLocation: true, locationError: null });
    try {
      const { status: currentStatus } = await Location.getForegroundPermissionsAsync();

      if (currentStatus !== 'granted') {
        console.log(' Requesting location permission...');
        const { status } = await Location.requestForegroundPermissionsAsync();

        if (status !== 'granted') {
          console.warn('Location permission not granted:', status);
          set({
            locationAddress: ' Location permission required - Enable in settings',
            loadingLocation: false,
            locationError: 'Permission denied',
          });
          return { lat: null, lng: null };
        }
      }

      

      try {
        console.log(' Getting current position...');
        const location_data = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          timeout: 10000,
          maxAge: 600000,
        });

        const lat = location_data.coords.latitude;
        const lng = location_data.coords.longitude;
        const location = { lat, lng };

        const formattedAddress = await reverseGeocodeCoordinates(lat, lng);

        console.log('✅ Location obtained:', { lat, lng, address: formattedAddress });

        set({
          userLocation: location,
          locationAddress: formattedAddress,
          loadingLocation: false,
        });

        // Do NOT auto-save to profiles — only SetServiceLocation Confirm does that
        return location;
      } catch (positionError) {
        console.error('getCurrentPositionAsync error:', positionError.message);

        try {
          const lastLocation = await Location.getLastKnownPositionAsync({
            maxAge: 600000,
          });

          if (lastLocation) {
            const lat = lastLocation.coords.latitude;
            const lng = lastLocation.coords.longitude;
            const location = { lat, lng };
            const formattedAddress = await reverseGeocodeCoordinates(lat, lng);

            set({
              userLocation: location,
              locationAddress: formattedAddress,
              loadingLocation: false,
            });
            return location;
          }
        } catch (fallbackError) {
          console.warn('Fallback location error:', fallbackError.message);
        }

        // Last resort: read confirmed service location from profile (read-only)
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('latitude, longitude, address')
            .eq('id', userId)
            .maybeSingle();

          if (profile?.latitude && profile?.longitude) {
            const location = { lat: profile.latitude, lng: profile.longitude };
            let addressToUse = profile.address;
            if (!addressToUse) {
              addressToUse = await reverseGeocodeCoordinates(
                profile.latitude,
                profile.longitude
              );
            }

            set({
              userLocation: location,
              locationAddress: addressToUse,
              loadingLocation: false,
            });
            return location;
          }
        } catch (profileError) {
          console.warn('Profile location load error:', profileError.message);
        }

        set({
          locationAddress: ' Location unavailable',
          loadingLocation: false,
          locationError: positionError.message,
        });

        return { lat: null, lng: null };
      }
    } catch (error) {
      console.error('❌ loadUserLocation error:', error.message);
      set({
        locationAddress: ' Unable to get location',
        loadingLocation: false,
        locationError: error.message,
      });
      return { lat: null, lng: null };
    }
  },

  fetchLocationSuggestions: async (text) => {
    set({ suggestionsLoading: true });
    try {
      const suggestions = await fetchAutocompleteSuggestions(text);
      set({ suggestions });
    } catch (error) {
      console.error('fetchLocationSuggestions error:', error);
      set({ suggestions: [] });
    } finally {
      set({ suggestionsLoading: false });
    }
  },

  selectSuggestion: async (suggestion) => {
    const formattedAddress = formatAddress(suggestion);
    set({
      locationAddress: formattedAddress,
      userLocation: {
        lat: suggestion.lat,
        lng: suggestion.lon,
      },
      suggestions: [],
    });
  },

  // ONLY place that marks service location as confirmed
  saveLocationToSupabase: async (userId, lat, lng, address) => {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          latitude: lat,
          longitude: lng,
          address: address,
          location_updated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);

      if (error) throw error;

      set({
        userLocation: { lat, lng },
        locationAddress: address,
      });

      console.log('✅ Location saved to Supabase successfully');
    } catch (error) {
      console.error('saveLocationToSupabase error:', error);
      throw error;
    }
  },

  updateLocationAddress: (address) => set({ locationAddress: address }),

  clearSuggestions: () => {
    set({ suggestions: [] });
  },

  reset: () =>
    set({
      userLocation: { lat: null, lng: null },
      locationAddress: 'Getting location...',
      locationError: null,
      suggestions: [],
    }),
}));