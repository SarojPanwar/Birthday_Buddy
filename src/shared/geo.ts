const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes straight-line (great-circle) distance in kilometers using the Haversine formula.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function formatDistanceKm(km: number | null | undefined): string {
  if (km === null || km === undefined || Number.isNaN(km)) return '';
  if (km < 1) return `${Math.round(km * 1000)} m away`;
  return `${km.toFixed(1)} km away`;
}

/**
 * Validates and normalizes an external URL to prevent javascript:/data: injection.
 */
export function sanitizeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Normalizes a phone/WhatsApp number to digits only (country code included when provided).
 */
export function normalizePhoneDigits(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/[^\d]/g, '');
}

/**
 * Builds an official WhatsApp click-to-chat URL with prefilled message & card link.
 * Does NOT assert that any message has been sent.
 */
export function buildWhatsAppShareUrl(options: {
  phone?: string | null;
  message: string;
  cardUrl?: string | null;
}): string {
  const digits = normalizePhoneDigits(options.phone);
  const parts = [options.message.trim()];
  if (options.cardUrl && sanitizeExternalUrl(options.cardUrl)) {
    parts.push(`View your birthday card: ${options.cardUrl.trim()}`);
  }
  const text = encodeURIComponent(parts.filter(Boolean).join('\n\n'));
  if (digits.length >= 7) {
    return `https://wa.me/${digits}?text=${text}`;
  }
  return `https://wa.me/?text=${text}`;
}

export interface SocialShareLinks {
  whatsapp: string;
  telegram: string;
  facebook: string | null;
  x: string;
  linkedin: string | null;
  sms: string;
}

/**
 * Builds safe prefilled share URLs for WhatsApp and supported social platforms.
 * URL fields are validated to allow only http/https schemes.
 */
export function buildSocialShareUrls(options: {
  message: string;
  cardUrl?: string | null;
  phone?: string | null;
}): SocialShareLinks {
  const safeUrl = sanitizeExternalUrl(options.cardUrl);
  const cleanMsg = options.message.trim();
  const fullText = safeUrl ? `${cleanMsg}\n\n${safeUrl}` : cleanMsg;

  return {
    whatsapp: buildWhatsAppShareUrl({
      phone: options.phone,
      message: cleanMsg,
      cardUrl: safeUrl,
    }),
    telegram: safeUrl
      ? `https://t.me/share/url?url=${encodeURIComponent(safeUrl)}&text=${encodeURIComponent(cleanMsg)}`
      : `https://t.me/share/url?url=&text=${encodeURIComponent(cleanMsg)}`,
    facebook: safeUrl
      ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(safeUrl)}&quote=${encodeURIComponent(cleanMsg)}`
      : null,
    x: safeUrl
      ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(cleanMsg)}&url=${encodeURIComponent(safeUrl)}`
      : `https://twitter.com/intent/tweet?text=${encodeURIComponent(cleanMsg)}`,
    linkedin: safeUrl
      ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(safeUrl)}`
      : null,
    sms: `sms:?body=${encodeURIComponent(fullText)}`,
  };
}

export function buildSurpriseDedupeKey(surpriseId: number, scheduledIso: string): string {
  return `surprise:${surpriseId}:${scheduledIso.slice(0, 16)}`;
}

export function formatRecipientAddressLine(b: {
  deliveryAddress?: string | null;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
}): string {
  return [b.deliveryAddress, b.city, b.state, b.pinCode]
    .map((p) => (p ?? '').trim())
    .filter(Boolean)
    .join(', ');
}
