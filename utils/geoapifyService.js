const GEOAPIFY_API_KEY = '7b15de467c814b1e928fc90e6c56e01a';
const AUTOCOMPLETE_URL = 'https://api.geoapify.com/v1/geocode/autocomplete';
const GEOCODING_URL = 'https://api.geoapify.com/v1/geocode/search';
const REVERSE_GEOCODING_URL = 'https://api.geoapify.com/v1/geocode/reverse';

/**
 * Fetch autocomplete suggestions from Geoapify
 */
export async function fetchAutocompleteSuggestions(text, limit = 10) {
  if (!text || text.trim().length < 2) return [];

  try {
    const encodedText = encodeURIComponent(text);
    const url =
      `${AUTOCOMPLETE_URL}?text=${encodedText}&filter=countrycode:ng&bias=countrycode:ng&limit=${limit}&apiKey=${GEOAPIFY_API_KEY}`;

    console.log("Request URL:", url);

    const response = await fetch(url);

    console.log("Status:", response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Geoapify Error:", errorText);
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    console.log("Geoapify Response:", data);

  return (data.features || []).map((feature) => {
  const result = feature.properties;

  return {
    address_line1: result.address_line1,
    address_line2: result.address_line2,
    city: result.city,
    state: result.state,
    country: result.country,
    postcode: result.postcode,
    lat: result.lat,
    lon: result.lon,
    formatted: result.formatted,
    place_id: result.place_id,
  };
});
  } catch (error) {
    console.error("Autocomplete error:", error);
    return [];
  }
}

/**
 * Get detailed coordinates from an address using geocoding
 */
export async function geocodeAddress(address) {
  if (!address || address.trim().length === 0) return null;

  try {
    const encodedAddress = encodeURIComponent(address);
    const url = `${GEOCODING_URL}?text=${encodedAddress}&apiKey=${GEOAPIFY_API_KEY}`;

    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();

    if (!data.results || data.results.length === 0) return null;

    const result = data.results[0];
    return {
      address_line1: result.address_line1,
      address_line2: result.address_line2,
      city: result.city,
      state: result.state,
      country: result.country,
      postcode: result.postcode,
      lat: result.lat,
      lon: result.lon,
      formatted: result.formatted,
      place_id: result.place_id,
    };
  } catch (error) {
    console.error('Geocoding error:', error);
    return null;
  }
}

/**
 * Reverse geocode coordinates to get address
 */
export async function reverseGeocodeCoordinates(lat, lng) {
  if (!lat || !lng) return null;

  try {
    const url = `${REVERSE_GEOCODING_URL}?lat=${lat}&lon=${lng}&apiKey=${GEOAPIFY_API_KEY}`;
    
    console.log('🔄 Reverse geocoding...');

    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    if (data.features && data.features.length > 0) {
      const feature = data.features[0];
      const properties = feature.properties;
      
      // Build address from available properties
      const addressParts = [];
      if (properties.address_line1) addressParts.push(properties.address_line1);
      if (properties.address_line2) addressParts.push(properties.address_line2);
      if (properties.city) addressParts.push(properties.city);
      if (properties.country) addressParts.push(properties.country);
      
      const formattedAddress = addressParts.join(', ') || properties.formatted;
      console.log('✅ Reverse geocoded address:', formattedAddress);
      return formattedAddress;
    }
    
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  } catch (error) {
    console.error('❌ Reverse geocoding error:', error.message);
    // Return coordinates as fallback
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
}

/**
 * Format a location object into a readable address string
 */
export function formatAddress(location) {
  const parts = [];

  if (location.address_line1) parts.push(location.address_line1);
  if (location.city) parts.push(location.city);
  if (location.state) parts.push(location.state);
  if (location.country) parts.push(location.country);

  return parts.join(', ') || 'Unknown Location';
}

/**
 * Format autocomplete result into readable address
 */
export function formatAutocompleteResult(result) {
  return result.formatted || formatAddress(result);
}