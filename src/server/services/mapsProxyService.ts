// Server-side proxy for Google Maps Geocoding REST API.
// Uses dedicated GOOGLE_MAPS_SERVER_API_KEY strictly from server env (no VITE_ fallback).

export interface GeocodedAddress {
  formattedAddress: string;
  city: string;
  state: string;
  pinCode: string;
  lat: number;
  lng: number;
}

function getServerMapsKey(): string | null {
  const key = (process.env.GOOGLE_MAPS_SERVER_API_KEY || '').trim();
  return key || null;
}

export function isServerReverseGeocodeConfigured(): boolean {
  return Boolean(getServerMapsKey());
}

function extractAddressParts(
  components: Array<{ long_name: string; types: string[] }> | undefined,
): { city: string; state: string; pinCode: string } {
  let city = '';
  let state = '';
  let pinCode = '';
  for (const c of components ?? []) {
    if (!city && (c.types.includes('locality') || c.types.includes('administrative_area_level_2'))) {
      city = c.long_name;
    }
    if (!state && c.types.includes('administrative_area_level_1')) {
      state = c.long_name;
    }
    if (!pinCode && c.types.includes('postal_code')) {
      pinCode = c.long_name;
    }
  }
  return { city, state, pinCode };
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<{ result: GeocodedAddress | null; quotaExceeded?: boolean; configMissing?: boolean; error?: string }> {
  const key = getServerMapsKey();
  if (!key) {
    return {
      result: null,
      configMissing: true,
      error: 'Server geocoding is not configured. Set GOOGLE_MAPS_SERVER_API_KEY in server environment variables.',
    };
  }

  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('latlng', `${lat},${lng}`);
    url.searchParams.set('key', key);

    const response = await fetch(url.toString());
    if (response.status === 429) {
      return { result: null, quotaExceeded: true, error: 'Location lookup limit reached. Please try again later.' };
    }

    const data = (await response.json()) as {
      status?: string;
      error_message?: string;
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{ long_name: string; types: string[] }>;
        geometry?: { location?: { lat: number; lng: number } };
      }>;
    };

    if (data.status === 'OVER_QUERY_LIMIT') {
      return { result: null, quotaExceeded: true, error: 'Location lookup limit reached. Please try again later.' };
    }
    if (data.status !== 'OK' || !data.results?.[0]) {
      console.error('Reverse geocoding upstream status:', data.status, data.error_message || '');
      return {
        result: null,
        error: 'No address could be found for those coordinates.',
      };
    }

    const top = data.results[0];
    const parts = extractAddressParts(top.address_components);
    return {
      result: {
        formattedAddress: top.formatted_address ?? '',
        city: parts.city,
        state: parts.state,
        pinCode: parts.pinCode,
        lat: top.geometry?.location?.lat ?? lat,
        lng: top.geometry?.location?.lng ?? lng,
      },
    };
  } catch (error) {
    console.error('Reverse geocoding request failed:', error);
    return {
      result: null,
      error: 'Unable to look up that location right now. Please try again.',
    };
  }
}

export async function forwardGeocodeAddress(
  query: string,
): Promise<{ result: GeocodedAddress | null; quotaExceeded?: boolean; configMissing?: boolean; error?: string }> {
  const key = getServerMapsKey();
  if (!key) {
    return {
      result: null,
      configMissing: true,
      error: 'Server geocoding is not configured. Set GOOGLE_MAPS_SERVER_API_KEY in server environment variables.',
    };
  }

  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('address', query);
    url.searchParams.set('key', key);

    const response = await fetch(url.toString());
    if (response.status === 429) {
      return { result: null, quotaExceeded: true, error: 'Location lookup limit reached. Please try again later.' };
    }

    const data = (await response.json()) as {
      status?: string;
      error_message?: string;
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{ long_name: string; types: string[] }>;
        geometry?: { location?: { lat: number; lng: number } };
      }>;
    };

    if (data.status === 'OVER_QUERY_LIMIT') {
      return { result: null, quotaExceeded: true, error: 'Location lookup limit reached. Please try again later.' };
    }
    if (data.status !== 'OK' || !data.results?.[0]?.geometry?.location) {
      console.error('Forward geocoding upstream status:', data.status, data.error_message || '');
      return {
        result: null,
        error: 'No matching location was found for that address.',
      };
    }

    const top = data.results[0];
    const parts = extractAddressParts(top.address_components);
    return {
      result: {
        formattedAddress: top.formatted_address ?? query,
        city: parts.city,
        state: parts.state,
        pinCode: parts.pinCode,
        lat: top.geometry!.location!.lat,
        lng: top.geometry!.location!.lng,
      },
    };
  } catch (error) {
    console.error('Forward geocoding request failed:', error);
    return {
      result: null,
      error: 'Unable to search that address right now. Please try again.',
    };
  }
}
