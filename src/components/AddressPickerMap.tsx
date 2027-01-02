import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { MapPin, Search, Loader2, LocateFixed } from 'lucide-react';
import { isMapsKeyConfigured, isQuotaError, triggerMapsQuotaExceeded } from '../lib/mapsQuota';

export interface PickedLocation {
  deliveryAddress: string;
  city: string;
  state: string;
  pinCode: string;
  latitude: number;
  longitude: number;
}

interface AddressPickerMapProps {
  initialLat: number | null;
  initialLng: number | null;
  initialQuery?: string;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onSelect: (location: PickedLocation) => void;
}

function extractAddressParts(
  components: google.maps.places.AddressComponent[] | undefined,
): { city: string; state: string; pinCode: string } {
  let city = '';
  let state = '';
  let pinCode = '';
  for (const c of components ?? []) {
    if (!city && (c.types.includes('locality') || c.types.includes('administrative_area_level_2'))) {
      city = c.longText ?? '';
    }
    if (!state && c.types.includes('administrative_area_level_1')) {
      state = c.longText ?? '';
    }
    if (!pinCode && c.types.includes('postal_code')) {
      pinCode = c.longText ?? '';
    }
  }
  return { city, state, pinCode };
}

export function AddressPickerMap({
  initialLat,
  initialLng,
  initialQuery,
  apiFetch,
  onSelect,
}: AddressPickerMapProps) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastKeyRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [query, setQuery] = useState(initialQuery ?? '');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [markerPos, setMarkerPos] = useState<{ lat: number; lng: number } | null>(
    initialLat !== null && initialLng !== null ? { lat: initialLat, lng: initialLng } : null,
  );
  const [center, setCenter] = useState<{ lat: number; lng: number }>(
    initialLat !== null && initialLng !== null
      ? { lat: initialLat, lng: initialLng }
      : { lat: 28.6139, lng: 77.209 }, // Default neutral view (New Delhi) when no pin yet
  );

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      lastKeyRef.current = null;
      return;
    }
    if (lastKeyRef.current === trimmed) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastKeyRef.current = trimmed;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      setSearching(true);
      setNotice(null);
      placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          setSuggestions(res.suggestions ?? []);
        })
        .catch((err) => {
          if (cancelled) return;
          if (isQuotaError(err)) {
            triggerMapsQuotaExceeded();
          }
          setNotice('Could not load address suggestions right now. You can enter the address manually.');
          setSuggestions([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, query]);

  if (!isMapsKeyConfigured()) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
        Interactive map picker requires Google Maps configuration. You can still enter the delivery
        address, city, state, and PIN code manually above.
      </div>
    );
  }

  const handleChooseSuggestion = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    const pred = suggestion.placePrediction;
    if (!pred) return;
    setSuggestions([]);
    setSearching(true);
    setNotice(null);
    try {
      const place = pred.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'addressComponents'],
      });
      sessionTokenRef.current = null; // End session after details fetch
      const loc = place.location;
      if (!loc) {
        setNotice('Selected address did not return coordinates.');
        return;
      }
      const lat = loc.lat();
      const lng = loc.lng();
      const parts = extractAddressParts(place.addressComponents);
      const formatted = place.formattedAddress || place.displayName || query;
      setMarkerPos({ lat, lng });
      setCenter({ lat, lng });
      setQuery(formatted);
      lastKeyRef.current = formatted.trim();
      onSelectRef.current({
        deliveryAddress: formatted,
        city: parts.city,
        state: parts.state,
        pinCode: parts.pinCode,
        latitude: lat,
        longitude: lng,
      });
    } catch (err) {
      if (isQuotaError(err)) {
        triggerMapsQuotaExceeded();
      }
      setNotice('Unable to fetch place details. Please try another search or drop a pin.');
    } finally {
      setSearching(false);
    }
  };

  const handlePlacePin = async (lat: number, lng: number) => {
    setMarkerPos({ lat, lng });
    setCenter({ lat, lng });
    setPinLoading(true);
    setNotice(null);

    try {
      const res = await apiFetch('/api/maps/geocode', {
        method: 'POST',
        body: JSON.stringify({ lat, lng }),
      });
      if (res.status === 429) {
        triggerMapsQuotaExceeded();
        onSelectRef.current({
          deliveryAddress: query,
          city: '',
          state: '',
          pinCode: '',
          latitude: lat,
          longitude: lng,
        });
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as {
          address?: { formattedAddress: string; city: string; state: string; pinCode: string };
        };
        if (data.address) {
          setQuery(data.address.formattedAddress);
          lastKeyRef.current = data.address.formattedAddress.trim();
          onSelectRef.current({
            deliveryAddress: data.address.formattedAddress,
            city: data.address.city,
            state: data.address.state,
            pinCode: data.address.pinCode,
            latitude: lat,
            longitude: lng,
          });
          return;
        }
      }
      // Graceful fallback when server reverse geocode key is referrer-restricted
      onSelectRef.current({
        deliveryAddress: query,
        city: '',
        state: '',
        pinCode: '',
        latitude: lat,
        longitude: lng,
      });
      setNotice('Pin coordinates saved. Fill in or verify the street address fields above.');
    } catch {
      onSelectRef.current({
        deliveryAddress: query,
        city: '',
        state: '',
        pinCode: '',
        latitude: lat,
        longitude: lng,
      });
    } finally {
      setPinLoading(false);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setNotice('Your browser does not support geolocation.');
      return;
    }
    setPinLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void handlePlacePin(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setPinLoading(false);
        setNotice('Location permission was denied. Search for an address or tap on the map instead.');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6c5f79]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search street, locality, city, or PIN code…"
            className="min-h-[40px] w-full rounded-xl border border-[#f1dfe7] bg-white py-2 pl-9 pr-8 text-sm text-[#1f1629] placeholder:text-[#9c8ea9] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15 sm:min-h-0"
          />
          {(searching || pinLoading) && (
            <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#e11d48]" />
          )}

          {suggestions.length > 0 && (
            <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#f1dfe7] bg-white p-1 shadow-lg">
              {suggestions.map((s, idx) => {
                const label = s.placePrediction?.text?.text || '';
                if (!label) return null;
                return (
                  <li key={s.placePrediction?.placeId || idx}>
                    <button
                      type="button"
                      onClick={() => void handleChooseSuggestion(s)}
                      className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-xs text-[#1f1629] hover:bg-[#fff1f2]"
                    >
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#e11d48]" />
                      <span>{label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <button
          type="button"
          onClick={handleUseCurrentLocation}
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#f1dfe7] bg-[#fff7ed] px-3 py-2 text-xs font-semibold text-[#c2410c] hover:bg-[#ffedd5] sm:min-h-0"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          Use my location
        </button>
      </div>

      <div className="h-56 w-full overflow-hidden rounded-xl border border-[#f1dfe7]">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultZoom={markerPos ? 14 : 11}
          center={center}
          onCameraChanged={(ev) => {
            if (ev.detail?.center) {
              setCenter({ lat: ev.detail.center.lat, lng: ev.detail.center.lng });
            }
          }}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          onClick={(e) => {
            if (e.detail.latLng) {
              void handlePlacePin(e.detail.latLng.lat, e.detail.latLng.lng);
            }
          }}
          style={{ width: '100%', height: '100%' }}
        >
          {markerPos && (
            <AdvancedMarker position={markerPos} title="Recipient delivery pin">
              <Pin background="#e11d48" borderColor="#9f1239" glyphColor="#ffffff" />
            </AdvancedMarker>
          )}
        </GoogleMap>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6c5f79]">
        <span>Tap anywhere on the map to drop or move the recipient&apos;s delivery pin.</span>
        {markerPos && (
          <span className="font-mono text-[#4a3f57]">
            {markerPos.lat.toFixed(5)}, {markerPos.lng.toFixed(5)}
          </span>
        )}
      </div>

      {notice && (
        <p className="rounded-lg bg-[#fff7ed] px-3 py-1.5 text-xs text-[#9a3412]">{notice}</p>
      )}
    </div>
  );
}
