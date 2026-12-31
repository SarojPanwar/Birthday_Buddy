// Note: Server-side proxy for Google Maps Geocoding REST API to avoid client CORS (CF1).
// Uses GOOGLE_MAPS_API_KEY (or fallback VITE_GOOGLE_MAPS_API_KEY) strictly from server env.

export interface GeocodedAddress {
  formattedAddress: string;
  city: string;
  state: string;
  pinCode: string;
  lat: number;
  lng: number;
}

function getServerMapsKey(): string | null {
  return process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || null;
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
): Promise<{ result: GeocodedAddress | null; quotaExceeded?: boolean; error?: string }> {
  const key = getServerMapsKey();
  if (!key) {
    return { result: null, error: 'Google Maps Geocoding API key is not configured on the server.' };
  }

  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('latlng', `${lat},${lng}`);
    url.searchParams.set('key', key);

    const response = await fetch(url.toString());
    if (response.status === 429) {
      return { result: null, quotaExceeded: true, error: 'Google Maps quota exceeded.' };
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
      return { result: null, quotaExceeded: true, error: 'Google Maps quota exceeded.' };
    }
    if (data.status !== 'OK' || !data.results?.[0]) {
      return {
        result: null,
        error: data.error_message || `No address found for these coordinates (${data.status ?? 'UNKNOWN'}).`,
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
    return {
      result: null,
      error: error instanceof Error ? error.message : 'Unable to reverse geocode coordinates.',
    };
  }
}

export async function forwardGeocodeAddress(
  query: string,
): Promise<{ result: GeocodedAddress | null; quotaExceeded?: boolean; error?: string }> {
  const key = getServerMapsKey();
  if (!key) {
    return { result: null, error: 'Google Maps Geocoding API key is not configured on the server.' };
  }

  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('address', query);
    url.searchParams.set('key', key);

    const response = await fetch(url.toString());
    if (response.status === 429) {
      return { result: null, quotaExceeded: true, error: 'Google Maps quota exceeded.' };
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
      return { result: null, quotaExceeded: true, error: 'Google Maps quota exceeded.' };
    }
    if (data.status !== 'OK' || !data.results?.[0]?.geometry?.location) {
      return {
        result: null,
        error: data.error_message || `Address lookup returned no results (${data.status ?? 'UNKNOWN'}).`,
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
    return {
      result: null,
      error: error instanceof Error ? error.message : 'Unable to geocode address.',
    };
  }
}
