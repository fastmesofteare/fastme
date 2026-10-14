// utils/googleRoutes.js
import polyline from '@mapbox/polyline';

const GOOGLE_ROUTES_API_BASE = 'https://routes.googleapis.com/directions/v2:computeRoutes';

// Store in environment variable or configuration
const GOOGLE_ROUTES_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_ROUTES_API_KEY;

if (!GOOGLE_ROUTES_API_KEY) {
  console.warn('GOOGLE_ROUTES_API_KEY is not set. Routes API will not work.');
}

/**
 * Fetch a route from provider location to customer destination using Google Routes API.
 * Returns route data including polyline, distance, and duration.
 */
export async function getRouteFromProviderToCustomer(providerLocation, customerLocation) {
  if (!providerLocation || !customerLocation) {
    console.error('Invalid locations for routing.');
    return null;
  }

  if (!GOOGLE_ROUTES_API_KEY) {
    console.error('Google Routes API key not configured.');
    return null;
  }

  try {
    const response = await fetch(GOOGLE_ROUTES_API_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_ROUTES_API_KEY,
      },
      body: JSON.stringify({
        origin: {
          location: {
            latLng: {
              latitude: providerLocation.latitude,
              longitude: providerLocation.longitude,
            },
          },
        },
        destination: {
          location: {
            latLng: {
              latitude: customerLocation.latitude,
              longitude: customerLocation.longitude,
            },
          },
        },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
      }),
    });

    if (!response.ok) {
      console.error(`Google Routes API error: ${response.status}`, await response.text());
      return null;
    }

    const data = await response.json();
    const route = data.routes?.[0];

    if (!route) {
      console.warn('No route found from Google Routes API.');
      return null;
    }

    // Decode the polyline
    const encodedPolyline = route.polyline?.encodedPolyline;
    let polylineCoordinates = [];

    if (encodedPolyline) {
      try {
        const decoded = polyline.decode(encodedPolyline);
        polylineCoordinates = decoded.map(([latitude, longitude]) => ({
          latitude,
          longitude,
        }));
      } catch (error) {
        console.error('Error decoding polyline:', error);
      }
    }

    const duration = route.duration;
    const distanceMeters = route.distanceMeters;

    return {
      polyline: polylineCoordinates,
      duration, // e.g., "480s"
      distanceMeters,
      legs: route.legs || [],
      steps: route.legs?.flatMap((leg) => leg.steps || []) || [],
    };
  } catch (error) {
    console.error('Error fetching route from Google Routes API:', error);
    return null;
  }
}

/**
 * Parse duration string (e.g., "480s") into readable format.
 */
export function formatDuration(durationStr) {
  if (!durationStr) return '';
  const seconds = parseInt(durationStr.replace('s', ''), 10);
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}min`;
}

/**
 * Calculate distance in km.
 */
export function formatDistance(distanceMeters) {
  if (!distanceMeters) return '';
  const km = (distanceMeters / 1000).toFixed(1);
  return `${km} km`;
}

export default {
  getRouteFromProviderToCustomer,
  formatDuration,
  formatDistance,
};