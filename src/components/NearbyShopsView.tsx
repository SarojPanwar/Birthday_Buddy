import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Cake,
  Calendar,
  ExternalLink,
  Flower2,
  Gift,
  LocateFixed,
  MapPin,
  Phone,
  Search,
  Sparkles,
  Star,
  Clock,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type { BirthdayDTO, NearbyShop, ShopCategory } from '../shared/types';
import {
  formatDistanceKm,
  formatRecipientAddressLine,
  haversineDistanceKm,
  sanitizeExternalUrl,
} from '../shared/geo';
import { isMapsKeyConfigured, isQuotaError, triggerMapsQuotaExceeded } from '../lib/mapsQuota';

interface NearbyShopsViewProps {
  birthdays: BirthdayDTO[];
  initialBirthdayId: number | null;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onEditBirthday: (birthday: BirthdayDTO) => void;
}

const CATEGORY_CONFIG: Array<{
  id: ShopCategory;
  label: string;
  query: string;
  color: string;
  icon: typeof Cake;
}> = [
  { id: 'cakes', label: 'Cakes & Bakeries', query: 'cake shop bakery', color: '#e11d48', icon: Cake },
  { id: 'flowers', label: 'Flowers', query: 'flower shop florist', color: '#db2777', icon: Flower2 },
  { id: 'chocolates', label: 'Chocolates', query: 'chocolate shop dessert', color: '#b45309', icon: Sparkles },
  { id: 'gifts', label: 'Gifts', query: 'gift shop', color: '#0284c7', icon: Gift },
];

export function NearbyShopsView({
  birthdays,
  initialBirthdayId,
  apiFetch,
  onEditBirthday,
}: NearbyShopsViewProps) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastSearchKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);

  const [selectedBirthdayId, setSelectedBirthdayId] = useState<string>(
    initialBirthdayId ? String(initialBirthdayId) : '',
  );
  const [category, setCategory] = useState<ShopCategory>('cakes');
  const [deliveryDate, setDeliveryDate] = useState<string>(() => {
    const b = birthdays.find((item) => item.id === initialBirthdayId);
    return b?.nextBirthdayDate ?? new Date().toISOString().slice(0, 10);
  });
  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [targetLocation, setTargetLocation] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [shops, setShops] = useState<NearbyShop[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedBirthday = useMemo(
    () => birthdays.find((b) => String(b.id) === selectedBirthdayId) ?? null,
    [birthdays, selectedBirthdayId],
  );

  // When a birthday recipient is selected (e.g. from "Send a Gift"), resolve their delivery address
  const applyRecipientLocation = useCallback(
    async (b: BirthdayDTO) => {
      setError(null);
      if (b.nextBirthdayDate) setDeliveryDate(b.nextBirthdayDate);

      if (b.latitude !== null && b.longitude !== null) {
        const addrLabel =
          formatRecipientAddressLine(b) || b.city || `${b.personName}'s delivery location`;
        setTargetLocation({ lat: b.latitude, lng: b.longitude, label: `${b.personName}: ${addrLabel}` });
        setSearchInput(addrLabel);
        return;
      }

      const addr = formatRecipientAddressLine(b);
      if (!addr) {
        setTargetLocation(null);
        setShops([]);
        setError(
          `${b.personName} does not have a delivery address saved yet. Edit their birthday profile to add an address, or search for a city or PIN code above.`,
        );
        return;
      }

      setSearchInput(addr);
      if (placesLib) {
        try {
          const { places } = await placesLib.Place.searchByText({
            textQuery: addr,
            fields: ['location', 'formattedAddress'],
            maxResultCount: 1,
          });
          const p = places?.[0];
          if (p?.location) {
            setTargetLocation({
              lat: p.location.lat(),
              lng: p.location.lng(),
              label: `${b.personName}: ${p.formattedAddress || addr}`,
            });
            return;
          }
        } catch (err) {
          if (isQuotaError(err)) {
            triggerMapsQuotaExceeded();
            setError('Google Maps quota reached. Please try again later.');
            return;
          }
        }
      }

      // Fallback via server Geocoding proxy
      try {
        const res = await apiFetch('/api/maps/geocode', {
          method: 'POST',
          body: JSON.stringify({ address: addr }),
        });
        if (res.status === 429) {
          triggerMapsQuotaExceeded();
          setError('Google Maps quota reached.');
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as {
            address?: { lat: number; lng: number; formattedAddress: string };
          };
          if (data.address) {
            setTargetLocation({
              lat: data.address.lat,
              lng: data.address.lng,
              label: `${b.personName}: ${data.address.formattedAddress}`,
            });
            return;
          }
        }
      } catch {
        // handled below
      }
      setError(`Could not locate "${addr}". Try searching the city or PIN code manually.`);
    },
    [placesLib, apiFetch],
  );

  // Sync incoming initialBirthdayId from "Send a Gift" button
  useEffect(() => {
    if (initialBirthdayId) {
      setSelectedBirthdayId(String(initialBirthdayId));
      const found = birthdays.find((b) => b.id === initialBirthdayId);
      if (found && placesLib) {
        void applyRecipientLocation(found);
      }
    }
  }, [initialBirthdayId, birthdays, placesLib, applyRecipientLocation]);

  // Debounced manual location autocomplete
  useEffect(() => {
    if (!placesLib) return;
    const trimmed = searchInput.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      return;
    }
    if (targetLocation && targetLocation.label.endsWith(trimmed)) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (!cancelled) setSuggestions(res.suggestions ?? []);
        })
        .catch((err) => {
          if (!cancelled && isQuotaError(err)) {
            triggerMapsQuotaExceeded();
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, searchInput, targetLocation]);

  // Fetch nearby real shops from Google Places API (New) whenever targetLocation or category changes
  const latKey = targetLocation ? targetLocation.lat.toFixed(4) : '';
  const lngKey = targetLocation ? targetLocation.lng.toFixed(4) : '';

  useEffect(() => {
    if (!placesLib || !targetLocation || !latKey || !lngKey) return;
    const requestKey = `${category}::${latKey}::${lngKey}`;
    if (lastSearchKeyRef.current === requestKey || inFlightRef.current) return;

    let cancelled = false;
    const cat = CATEGORY_CONFIG.find((c) => c.id === category) ?? CATEGORY_CONFIG[0];
    setLoading(true);
    setError(null);
    inFlightRef.current = true;

    placesLib.Place.searchByText({
      textQuery: cat.query,
      fields: [
        'id',
        'displayName',
        'formattedAddress',
        'location',
        'rating',
        'userRatingCount',
        'regularOpeningHours',
        'nationalPhoneNumber',
        'internationalPhoneNumber',
        'websiteURI',
        'googleMapsURI',
        'photos',
      ],
      locationBias: {
        center: { lat: targetLocation.lat, lng: targetLocation.lng },
        radius: 8000,
      },
      maxResultCount: 12,
      language: 'en',
    })
      .then(async (res) => {
        if (cancelled) return;
        lastSearchKeyRef.current = requestKey;
        const results: NearbyShop[] = [];
        for (const place of res.places ?? []) {
          const loc = place.location;
          if (!loc) continue;
          const pLat = loc.lat();
          const pLng = loc.lng();
          const dist = haversineDistanceKm(targetLocation.lat, targetLocation.lng, pLat, pLng);

          let isOpenNow: boolean | null = null;
          let openingHoursText: string[] = [];
          try {
            if (typeof place.isOpen === 'function') {
              const openVal = await place.isOpen();
              if (typeof openVal === 'boolean') isOpenNow = openVal;
            }
            if (place.regularOpeningHours?.weekdayDescriptions) {
              openingHoursText = place.regularOpeningHours.weekdayDescriptions.slice(0, 7);
            }
          } catch {
            // Optional fields
          }

          const firstPhoto = place.photos?.[0];
          let photoUrl: string | null = null;
          let photoAttributions: Array<{ displayName: string; uri: string | null }> = [];
          if (firstPhoto) {
            try {
              photoUrl = firstPhoto.getURI({ maxWidth: 420, maxHeight: 280 });
              photoAttributions = (firstPhoto.authorAttributions ?? []).map((a) => ({
                displayName: a.displayName || 'Contributor',
                uri: sanitizeExternalUrl(a.uri),
              }));
            } catch {
              photoUrl = null;
            }
          }

          results.push({
            id: place.id || `${pLat},${pLng},${place.displayName ?? ''}`,
            name: place.displayName || 'Local Shop',
            address: place.formattedAddress || '',
            lat: pLat,
            lng: pLng,
            distanceKm: dist,
            rating: typeof place.rating === 'number' ? place.rating : null,
            userRatingCount:
              typeof place.userRatingCount === 'number' ? place.userRatingCount : null,
            isOpenNow,
            openingHoursText,
            phone: place.internationalPhoneNumber || place.nationalPhoneNumber || null,
            websiteURI: sanitizeExternalUrl(place.websiteURI),
            googleMapsURI: sanitizeExternalUrl(place.googleMapsURI),
            photoUrl,
            photoAttributions,
            category,
          });
        }

        results.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
        setShops(results);
        setSelectedShopId(results[0]?.id ?? null);
        if (results.length === 0) {
          setError(`No ${cat.label.toLowerCase()} found near this location. Try another category or area.`);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        lastSearchKeyRef.current = requestKey; // Latch to prevent auto-retry loop
        if (isQuotaError(err)) {
          triggerMapsQuotaExceeded();
          setError('Google Maps Platform quota reached.');
        } else {
          setError('Unable to load nearby shops right now. Check your connection or try again.');
        }
        setShops([]);
      })
      .finally(() => {
        inFlightRef.current = false;
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, category, latKey, lngKey, targetLocation]);

  const handleManualSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setSuggestions([]);
    setSelectedBirthdayId('');
    setError(null);
    setLoading(true);
    lastSearchKeyRef.current = null;

    try {
      if (placesLib) {
        const { places } = await placesLib.Place.searchByText({
          textQuery: q,
          fields: ['location', 'formattedAddress', 'displayName'],
          maxResultCount: 1,
        });
        const top = places?.[0];
        if (top?.location) {
          setTargetLocation({
            lat: top.location.lat(),
            lng: top.location.lng(),
            label: top.formattedAddress || top.displayName || q,
          });
          setLoading(false);
          return;
        }
      }

      const res = await apiFetch('/api/maps/geocode', {
        method: 'POST',
        body: JSON.stringify({ address: q }),
      });
      if (res.status === 429) {
        triggerMapsQuotaExceeded();
        setError('Google Maps quota reached.');
      } else if (res.ok) {
        const data = (await res.json()) as {
          address?: { lat: number; lng: number; formattedAddress: string };
        };
        if (data.address) {
          setTargetLocation({
            lat: data.address.lat,
            lng: data.address.lng,
            label: data.address.formattedAddress,
          });
        }
      } else {
        setError(`Could not find location "${q}". Try a city name, locality, or PIN code.`);
      }
    } catch (err) {
      if (isQuotaError(err)) {
        triggerMapsQuotaExceeded();
      }
      setError('Unable to look up that location right now.');
    } finally {
      setLoading(false);
    }
  };

  const handlePickSuggestion = async (s: google.maps.places.AutocompleteSuggestion) => {
    const pred = s.placePrediction;
    if (!pred) return;
    setSuggestions([]);
    setSelectedBirthdayId('');
    setLoading(true);
    setError(null);
    lastSearchKeyRef.current = null;

    try {
      const place = pred.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      sessionTokenRef.current = null;
      if (place.location) {
        const label = place.formattedAddress || place.displayName || searchInput;
        setSearchInput(label);
        setTargetLocation({
          lat: place.location.lat(),
          lng: place.location.lng(),
          label,
        });
      }
    } catch (err) {
      if (isQuotaError(err)) {
        triggerMapsQuotaExceeded();
      }
      setError('Could not resolve that place.');
    } finally {
      setLoading(false);
    }
  };

  const handleDetectMyLocation = () => {
    if (!navigator.geolocation) {
      setError('Your browser does not support geolocation. Search manually instead.');
      return;
    }
    setLocating(true);
    setError(null);
    setSelectedBirthdayId('');
    lastSearchKeyRef.current = null;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setTargetLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Your current location',
        });
        setSearchInput('Your current location');
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError(
          'Location permission was denied. You can search any city, locality, PIN code, or select a recipient above.',
        );
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const selectedShop = useMemo(
    () => shops.find((s) => s.id === selectedShopId) ?? null,
    [shops, selectedShopId],
  );

  if (!isMapsKeyConfigured()) {
    return (
      <section className="rounded-3xl border border-[#f1dfe7] bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold text-[#1f1629]">Nearby Cake, Flower & Gift Shops</h2>
        <div className="mt-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Google Maps Platform is not configured yet.</p>
            <p className="mt-1">
              Enable Google Maps in AI Studio settings (or set <code>VITE_GOOGLE_MAPS_API_KEY</code>)
              to search live bakeries, cake shops, florists, chocolate stores, and gift shops near
              you or your recipient&apos;s delivery address.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <section className="rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#e11d48]">
              Send a Gift
            </p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#1f1629] sm:text-2xl">
              Nearby Cake, Bakery & Gift Shops
            </h2>
            <p className="mt-1 text-sm text-[#6c5f79]">
              Browse real shops near your recipient&apos;s delivery address or your own location, then
              continue directly on the shop&apos;s official website or contact them to order.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDetectMyLocation}
            disabled={locating}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#f1dfe7] bg-[#fff7ed] px-3.5 py-2.5 text-sm font-semibold text-[#c2410c] transition hover:bg-[#ffedd5] disabled:opacity-60 sm:min-h-0 sm:w-auto"
          >
            {locating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LocateFixed className="h-4 w-4" />
            )}
            Use my location
          </button>
        </div>

        {/* Recipient selector + delivery date + search bar */}
        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label
              htmlFor="shop-recipient-select"
              className="block text-xs font-bold uppercase tracking-wider text-[#6c5f79]"
            >
              Search near recipient
            </label>
            <select
              id="shop-recipient-select"
              value={selectedBirthdayId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedBirthdayId(val);
                lastSearchKeyRef.current = null;
                const found = birthdays.find((b) => String(b.id) === val);
                if (found) void applyRecipientLocation(found);
              }}
              className="mt-1.5 w-full rounded-xl border border-[#f1dfe7] bg-[#fffbf7] px-3 py-2.5 text-sm font-medium text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
            >
              <option value="">Choose a birthday person (optional)</option>
              {birthdays.map((b) => {
                const hasAddr = Boolean(b.city || b.deliveryAddress || b.latitude !== null);
                return (
                  <option key={b.id} value={b.id}>
                    {b.personName} {hasAddr ? `— ${b.city || 'Saved address'}` : '— No address yet'}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="lg:col-span-5">
            <label
              htmlFor="shop-location-search"
              className="block text-xs font-bold uppercase tracking-wider text-[#6c5f79]"
            >
              City, locality, PIN code, or address
            </label>
            <form onSubmit={handleManualSearchSubmit} className="relative mt-1.5 flex flex-col gap-2 min-[380px]:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6c5f79]" />
                <input
                  id="shop-location-search"
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="e.g., Connaught Place, New Delhi or 110001"
                  className="min-h-[42px] w-full rounded-xl border border-[#f1dfe7] bg-white py-2.5 pl-9 pr-3 text-sm text-[#1f1629] placeholder:text-[#9c8ea9] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15 sm:min-h-0"
                />
                {suggestions.length > 0 && (
                  <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-[#f1dfe7] bg-white p-1 shadow-xl">
                    {suggestions.map((s, idx) => {
                      const label = s.placePrediction?.text?.text || '';
                      if (!label) return null;
                      return (
                        <li key={s.placePrediction?.placeId || idx}>
                          <button
                            type="button"
                            onClick={() => void handlePickSuggestion(s)}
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
                type="submit"
                disabled={loading}
                className="min-h-[42px] shrink-0 rounded-xl bg-gradient-to-r from-[#e11d48] via-[#ec4899] to-[#f97316] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60 sm:min-h-0"
              >
                Search
              </button>
            </form>
          </div>

          <div className="lg:col-span-3">
            <label
              htmlFor="shop-delivery-date"
              className="block text-xs font-bold uppercase tracking-wider text-[#6c5f79]"
            >
              Preferred delivery date
            </label>
            <div className="relative mt-1.5">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6c5f79]" />
              <input
                id="shop-delivery-date"
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="w-full rounded-xl border border-[#f1dfe7] bg-[#fffbf7] py-2.5 pl-9 pr-3 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
              />
            </div>
          </div>
        </div>

        {/* Selected recipient address note */}
        {selectedBirthday && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#fff1f2]/70 px-4 py-2.5 text-xs text-[#4a3f57]">
            <span>
              <strong className="text-[#9f1239]">Delivery for {selectedBirthday.personName}:</strong>{' '}
              {formatRecipientAddressLine(selectedBirthday) || 'No delivery address saved yet.'}
            </span>
            <button
              type="button"
              onClick={() => onEditBirthday(selectedBirthday)}
              className="font-bold text-[#e11d48] hover:underline"
            >
              Edit address
            </button>
          </div>
        )}

        {/* Category Filters */}
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible sm:pb-0">
          {CATEGORY_CONFIG.map((item) => {
            const Icon = item.icon;
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setCategory(item.id);
                  lastSearchKeyRef.current = null;
                }}
                className={`inline-flex min-h-[38px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:min-h-0 ${
                  active
                    ? 'border-[#e11d48] bg-gradient-to-r from-[#e11d48] to-[#f97316] text-white shadow-sm'
                    : 'border-[#f1dfe7] bg-white text-[#4a3f57] hover:bg-[#fff7ed]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-[11px] text-[#6c5f79]">
          Shops, ratings, hours, and links come live from Google Maps Platform. Birthday Buddy does
          not display fabricated prices, stock, or order tracking—place your order directly on the
          shop&apos;s official website or by phone.
        </p>
      </section>

      {error && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Map + Shop Results Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="h-[300px] overflow-hidden rounded-3xl border border-[#f1dfe7] bg-white shadow-sm sm:h-[380px] lg:h-[460px]">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultZoom={12}
              center={targetLocation ? { lat: targetLocation.lat, lng: targetLocation.lng } : { lat: 28.6139, lng: 77.209 }}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              style={{ width: '100%', height: '100%' }}
            >
              {targetLocation && (
                <AdvancedMarker
                  position={{ lat: targetLocation.lat, lng: targetLocation.lng }}
                  title={targetLocation.label}
                >
                  <Pin background="#0284c7" borderColor="#0369a1" glyphColor="#ffffff" scale={1.15} />
                </AdvancedMarker>
              )}

              {shops.map((shop) => {
                const isSelected = shop.id === selectedShopId;
                return (
                  <AdvancedMarker
                    key={shop.id}
                    position={{ lat: shop.lat, lng: shop.lng }}
                    title={shop.name}
                    onClick={() => setSelectedShopId(shop.id)}
                  >
                    <Pin
                      background={isSelected ? '#e11d48' : '#f97316'}
                      borderColor={isSelected ? '#881337' : '#c2410c'}
                      glyphColor="#ffffff"
                      scale={isSelected ? 1.2 : 0.95}
                    />
                  </AdvancedMarker>
                );
              })}

              {selectedShop && (
                <InfoWindow
                  position={{ lat: selectedShop.lat, lng: selectedShop.lng }}
                  onCloseClick={() => setSelectedShopId(null)}
                >
                  <div className="max-w-[220px] p-1 text-[#1f1629]">
                    <p className="text-sm font-bold">{selectedShop.name}</p>
                    {selectedShop.rating !== null && (
                      <p className="mt-0.5 text-xs text-[#6c5f79]">
                        ★ {selectedShop.rating.toFixed(1)}
                        {selectedShop.userRatingCount ? ` (${selectedShop.userRatingCount})` : ''}
                      </p>
                    )}
                    {selectedShop.distanceKm !== null && (
                      <p className="mt-0.5 text-xs font-semibold text-[#e11d48]">
                        {formatDistanceKm(selectedShop.distanceKm)}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-[#4a3f57]">{selectedShop.address}</p>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          </div>
        </div>

        <div className="space-y-3 lg:col-span-5 lg:max-h-[460px] lg:overflow-y-auto lg:pr-1">
          {loading ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-[#f1dfe7] bg-white py-16 text-[#6c5f79]">
              <Loader2 className="h-6 w-6 animate-spin text-[#e11d48]" />
              <p className="mt-3 text-sm font-medium">Searching real nearby shops…</p>
            </div>
          ) : !targetLocation ? (
            <div className="rounded-3xl border border-dashed border-[#f1dfe7] bg-white p-8 text-center">
              <MapPin className="mx-auto h-8 w-8 text-[#ec4899]" />
              <p className="mt-3 text-sm font-bold text-[#1f1629]">Choose a delivery location</p>
              <p className="mt-1 text-xs text-[#6c5f79]">
                Pick a birthday person with a saved address, click &ldquo;Use my location&rdquo;,
                or search any city, locality, or PIN code.
              </p>
            </div>
          ) : shops.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#f1dfe7] bg-white p-8 text-center text-sm text-[#6c5f79]">
              No matching shops loaded for this location yet.
            </div>
          ) : (
            shops.map((shop) => {
              const active = shop.id === selectedShopId;
              return (
                <article
                  key={shop.id}
                  onClick={() => setSelectedShopId(shop.id)}
                  className={`cursor-pointer overflow-hidden rounded-2xl border bg-white transition ${
                    active
                      ? 'border-[#e11d48] ring-2 ring-[#e11d48]/15 shadow-md'
                      : 'border-[#f1dfe7] hover:border-[#f472b6]'
                  }`}
                >
                  {shop.photoUrl && (
                    <div className="relative h-32 w-full bg-[#fff1f2]">
                      <img
                        src={shop.photoUrl}
                        alt={shop.name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                      {shop.photoAttributions.length > 0 && (
                        <div className="absolute bottom-1 right-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] text-white">
                          Photo:{' '}
                          {shop.photoAttributions[0].uri ? (
                            <a
                              href={shop.photoAttributions[0].uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {shop.photoAttributions[0].displayName}
                            </a>
                          ) : (
                            shop.photoAttributions[0].displayName
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#1f1629]">{shop.name}</h3>
                      {shop.distanceKm !== null && (
                        <span className="shrink-0 text-[11px] font-bold text-[#e11d48]">
                          {formatDistanceKm(shop.distanceKm)}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#6c5f79]">
                      {shop.rating !== null && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#b45309]">
                          <Star className="h-3.5 w-3.5 fill-[#f59e0b] text-[#f59e0b]" />
                          {shop.rating.toFixed(1)}
                          {shop.userRatingCount !== null && (
                            <span className="font-normal text-[#6c5f79]">
                              ({shop.userRatingCount})
                            </span>
                          )}
                        </span>
                      )}
                      {shop.isOpenNow !== null && (
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            shop.isOpenNow ? 'text-[#0d9488]' : 'text-[#be123c]'
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          {shop.isOpenNow ? 'Open now' : 'Closed now'}
                        </span>
                      )}
                    </div>

                    {shop.address && (
                      <p className="mt-1.5 text-xs text-[#4a3f57]">{shop.address}</p>
                    )}

                    {deliveryDate && (
                      <p className="mt-1 text-[11px] text-[#6c5f79]">
                        Target delivery: <strong className="text-[#1f1629]">{deliveryDate}</strong>
                      </p>
                    )}

                    <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                      {shop.websiteURI && (
                        <a
                          href={shop.websiteURI}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="col-span-2 inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-[#e11d48] to-[#f97316] px-3 py-1.5 text-xs font-bold text-white hover:brightness-105 sm:col-span-1 sm:min-h-0"
                        >
                          Official website
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {shop.phone && (
                        <a
                          href={`tel:${shop.phone.replace(/[^\d+]/g, '')}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-[#f1dfe7] bg-[#fffbf7] px-3 py-1.5 text-xs font-semibold text-[#1f1629] hover:bg-[#fff1f2] sm:min-h-0"
                        >
                          <Phone className="h-3 w-3 text-[#0d9488]" />
                          Call
                        </a>
                      )}
                      {shop.googleMapsURI && (
                        <a
                          href={shop.googleMapsURI}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-[#f1dfe7] bg-white px-3 py-1.5 text-xs font-semibold text-[#0284c7] hover:bg-[#f0f9ff] sm:min-h-0"
                        >
                          Directions
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
