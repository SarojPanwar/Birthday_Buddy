import { buildWhatsAppShareUrl, normalizePhoneDigits } from '../shared/geo.ts';

export type WhatsAppPlatform = 'android' | 'ios' | 'desktop';

export const WHATSAPP_FALLBACK_URLS = {
  android: 'https://play.google.com/store/apps/details?id=com.whatsapp',
  ios: 'https://apps.apple.com/app/whatsapp-messenger/id310633997',
  desktop: 'https://web.whatsapp.com/',
} as const;

export interface WhatsAppFallbackOption {
  platform: WhatsAppPlatform;
  actionLabel: string;
  helperText: string;
  url: string;
}

/**
 * Detects whether the user is on Android, iOS (including iPadOS), or a desktop browser.
 */
export function detectWhatsAppPlatform(
  userAgent?: string,
  platformName?: string,
  maxTouchPoints?: number,
): WhatsAppPlatform {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const plat =
    platformName ?? (typeof navigator !== 'undefined' ? navigator.platform : '');
  const touch =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0);

  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  // iPadOS 13+ reports Macintosh in UA with multi-touch support
  if (plat === 'MacIntel' && touch > 1) return 'ios';
  return 'desktop';
}

/**
 * Returns the platform-appropriate fallback destination without redirecting automatically.
 */
export function getWhatsAppFallbackOption(
  platform: WhatsAppPlatform = detectWhatsAppPlatform(),
  options?: { phone?: string | null; message?: string; cardUrl?: string | null },
): WhatsAppFallbackOption {
  if (platform === 'android') {
    return {
      platform,
      actionLabel: 'Install WhatsApp',
      helperText:
        'If WhatsApp did not open on Android, you can try again, install it from Google Play, or copy the message.',
      url: WHATSAPP_FALLBACK_URLS.android,
    };
  }
  if (platform === 'ios') {
    return {
      platform,
      actionLabel: 'Install WhatsApp',
      helperText:
        'If WhatsApp did not open on iPhone or iPad, you can try again, install it from the App Store, or copy the message.',
      url: WHATSAPP_FALLBACK_URLS.ios,
    };
  }

  // Desktop fallback opens WhatsApp Web (with prefilled text/phone when available)
  const webUrl = options?.message
    ? buildWhatsAppWebFallbackUrl({
        phone: options.phone,
        message: options.message,
        cardUrl: options.cardUrl,
      })
    : WHATSAPP_FALLBACK_URLS.desktop;

  return {
    platform,
    actionLabel: 'Open WhatsApp Web',
    helperText:
      'If the WhatsApp desktop app did not open, you can try again, use WhatsApp Web in your browser, or copy the message.',
    url: webUrl,
  };
}

/**
 * Builds an official WhatsApp Click to Chat URL for app deep linking on Android/iOS/Desktop.
 */
export function buildWhatsAppClickToChatUrl(options: {
  phone?: string | null;
  message: string;
  cardUrl?: string | null;
}): string {
  return buildWhatsAppShareUrl(options);
}

/**
 * Builds an explicit WhatsApp Web fallback URL preserving recipient phone and message.
 */
export function buildWhatsAppWebFallbackUrl(options: {
  phone?: string | null;
  message: string;
  cardUrl?: string | null;
}): string {
  const digits = normalizePhoneDigits(options.phone);
  const parts = [options.message.trim()];
  if (options.cardUrl && /^https?:\/\//i.test(options.cardUrl.trim())) {
    parts.push(`View your birthday card: ${options.cardUrl.trim()}`);
  }
  const encodedText = encodeURIComponent(parts.filter(Boolean).join('\n\n'));
  if (encodedText) {
    return `https://web.whatsapp.com/send?${digits.length >= 7 ? `phone=${digits}&` : ''}text=${encodedText}`;
  }
  return WHATSAPP_FALLBACK_URLS.desktop;
}

/**
 * Formats the full birthday message text (with optional shareable card link) for clipboard copy.
 */
export function formatWhatsAppCopyText(message: string, cardUrl?: string | null): string {
  const parts = [message.trim()];
  if (cardUrl && /^https?:\/\//i.test(cardUrl.trim())) {
    parts.push(`View your birthday card: ${cardUrl.trim()}`);
  }
  return parts.filter(Boolean).join('\n\n');
}

/**
 * Opens an official WhatsApp Click to Chat link in response to a direct user gesture.
 * Does not use timers, visibility listeners, or auto-redirects to app stores.
 */
export function triggerWhatsAppLink(url: string): void {
  if (typeof document === 'undefined') return;
  if (!/^https:\/\/(wa\.me|web\.whatsapp\.com|api\.whatsapp\.com|play\.google\.com|apps\.apple\.com)\//i.test(url)) {
    return;
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
