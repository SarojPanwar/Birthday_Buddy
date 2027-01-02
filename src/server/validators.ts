import { z } from 'zod';
import { isValidCalendarDay, isValidTimezone } from './services/birthdayMath.ts';
import { CARD_CATEGORIES } from '../shared/types.ts';

export const MAX_CARD_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB decoded binary limit

export function getCurrentYear(referenceDate: Date = new Date()): number {
  return referenceDate.getUTCFullYear();
}

function estimateBase64DecodedBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return Number.POSITIVE_INFINITY;
  const b64 = dataUrl.slice(commaIdx + 1).trim();
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

const optionalShortText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalEmail = z
  .union([z.string().trim().email('Please enter a valid email address.').max(160), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null));

const optionalCoord = (min: number, max: number) =>
  z
    .union([z.coerce.number().min(min).max(max), z.literal(''), z.null()])
    .optional()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));

export const birthdayInputSchema = z
  .object({
    personName: z.string().trim().min(1, 'Please enter a name.').max(120, 'Name is too long.'),
    birthMonth: z.coerce.number().int().min(1).max(12),
    birthDay: z.coerce.number().int().min(1).max(31),
    birthYear: z
      .union([z.coerce.number().int().min(1900), z.null(), z.literal('')])
      .optional()
      .refine((yr) => yr === null || yr === undefined || yr === '' || yr <= getCurrentYear(), {
        message: 'Birth year cannot be in the future.',
      }),
    relationship: z.string().trim().min(1).max(50).default('Friend'),
    notes: z.string().trim().max(1000).optional().default(''),
    // Optional private recipient contact & delivery address fields
    fullName: optionalShortText(140),
    phone: optionalShortText(40),
    email: optionalEmail,
    whatsappNumber: optionalShortText(40),
    deliveryAddress: optionalShortText(400),
    city: optionalShortText(100),
    state: optionalShortText(100),
    pinCode: optionalShortText(20),
    latitude: optionalCoord(-90, 90),
    longitude: optionalCoord(-180, 180),
  })
  .refine((data) => isValidCalendarDay(data.birthMonth, data.birthDay), {
    message: 'That calendar date does not exist (for example, Feb 30 or Apr 31).',
    path: ['birthDay'],
  });

export const reminderInputSchema = z.object({
  birthdayId: z.coerce.number().int().positive(),
  daysBefore: z.coerce
    .number()
    .int()
    .min(0, 'Days before must be 0 or greater.')
    .max(365, 'Maximum is 365 days before.'),
  notifyTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Use 24-hour HH:mm time format (e.g. 09:00).'),
  timezone: z.string().trim().refine((tz) => isValidTimezone(tz), {
    message: 'Select a valid IANA timezone.',
  }),
  customMessage: z
    .string()
    .trim()
    .max(300, 'Keep custom messages under 300 characters.')
    .optional()
    .default(''),
  isPaused: z.boolean().optional().default(false),
});

export const reminderUpdateSchema = z.object({
  daysBefore: z.coerce.number().int().min(0).max(365).optional(),
  notifyTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
    .optional(),
  timezone: z
    .string()
    .trim()
    .refine((tz) => isValidTimezone(tz), { message: 'Select a valid IANA timezone.' })
    .optional(),
  customMessage: z.string().trim().max(300).optional(),
  isPaused: z.boolean().optional(),
});

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'updates-autopush.stage.mozaws.net',
  'updates-autopush.dev.mozaws.net',
  'push.apple.com',
  'web.push.apple.com',
  'notify.windows.com',
]);

const ALLOWED_PUSH_SUFFIXES = [
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
];

function isIpLiteral(hostname: string): boolean {
  if (hostname.includes(':') || hostname.startsWith('[') || hostname.endsWith(']')) {
    return true;
  }
  // Strict IPv4 literal check
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return true;
  }
  // Reject integer/hex/octal obfuscated IPv4 literals
  if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    return true;
  }
  return false;
}

export function isAllowedPushEndpoint(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith('.') || isIpLiteral(host)) {
    return false;
  }
  if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) {
    return true;
  }
  return ALLOWED_PUSH_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

export const pushSubscribeSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(2048)
    .refine(isAllowedPushEndpoint, 'Push endpoint must use an approved Web Push service domain over HTTPS.'),
  keys: z.object({
    p256dh: z.string().min(10).max(500),
    auth: z.string().min(5).max(200),
  }),
  deviceLabel: z.string().trim().max(80).optional().default('Web Browser'),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().url().max(2048),
});

export const wishRequestSchema = z.object({
  personName: z.string().trim().min(1, 'Recipient name is required.').max(120),
  relationship: z.string().trim().min(1).max(60).default('Friend'),
  tone: z.enum(['emotional', 'funny', 'formal', 'short']),
  language: z.enum(['English', 'Hindi']),
  notes: z.string().trim().max(400).optional().default(''),
  turningAge: z.union([z.coerce.number().int().min(1).max(130), z.null()]).optional(),
});

export const signupSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, 'Username must be at least 2 characters.')
    .max(60, 'Username must be 60 characters or fewer.'),
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be 128 characters or fewer.'),
  rememberMe: z.boolean().optional().default(true),
  defaultTimezone: z
    .string()
    .trim()
    .refine((tz) => isValidTimezone(tz), {
      message: 'Select a valid IANA timezone.',
    })
    .optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z.string().min(1, 'Please enter your password.').max(128),
  rememberMe: z.boolean().optional().default(false),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(160),
});

export const resetPasswordSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/, 'This password reset link is invalid or has expired.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be 128 characters or fewer.'),
});

export const preferencesSchema = z.object({
  username: z.string().trim().min(2, 'Username must be at least 2 characters.').max(60).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  defaultTimezone: z
    .string()
    .trim()
    .refine((tz) => isValidTimezone(tz), {
      message: 'Select a valid IANA timezone.',
    })
    .optional(),
});

const safeImageDataUrl = z
  .union([
    z
      .string()
      .max(2_800_000, 'Uploaded photo is too large (max 2 MB).')
      .refine(
        (val) =>
          val.startsWith('data:image/jpeg;base64,') ||
          val.startsWith('data:image/png;base64,') ||
          val.startsWith('data:image/webp;base64,'),
        'Photo must be a JPEG, PNG, or WebP image.',
      )
      .refine(
        (val) => estimateBase64DecodedBytes(val) <= MAX_CARD_PHOTO_BYTES,
        'Uploaded photo exceeds the 2 MB limit.',
      ),
    z.null(),
    z.literal(''),
  ])
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null));

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code.');

const optionalHexColor = z
  .union([hexColorSchema, z.null(), z.literal('')])
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null));

const cardBackgroundSchema = z.object({
  type: z.enum(['solid', 'gradient', 'image']),
  color: hexColorSchema,
  gradientFrom: hexColorSchema,
  gradientTo: hexColorSchema,
  gradientVia: optionalHexColor,
  gradientDirection: z.enum(['vertical', 'horizontal', 'diagonal', 'radial']),
  imageDataUrl: safeImageDataUrl,
  imageFit: z.enum(['cover', 'contain']).default('cover'),
  imageOpacity: z.number().min(0.05).max(1).default(1),
  showFrame: z.boolean().default(true),
  frameColor: hexColorSchema.default('#e11d48'),
  showTopRibbon: z.boolean().default(true),
});

const baseElementFields = {
  id: z.string().trim().min(1).max(64),
  x: z.number().finite().min(-300).max(900),
  y: z.number().finite().min(-300).max(1100),
  width: z.number().finite().min(20).max(1200),
  height: z.number().finite().min(20).max(1400),
  rotation: z.number().finite().min(-180).max(180),
  opacity: z.number().finite().min(0.05).max(1),
};

const cardTextElementSchema = z.object({
  ...baseElementFields,
  type: z.literal('text'),
  text: z.string().max(1500),
  fontFamily: z.string().trim().min(1).max(120),
  fontSize: z.number().finite().min(10).max(120),
  fontWeight: z.union([
    z.literal(400),
    z.literal(500),
    z.literal(600),
    z.literal(700),
    z.literal(800),
  ]),
  fontStyle: z.enum(['normal', 'italic']),
  textAlign: z.enum(['left', 'center', 'right']),
  letterSpacing: z.number().finite().min(-2).max(14),
  lineHeight: z.number().finite().min(0.9).max(2.2),
  color: hexColorSchema,
  uppercase: z.boolean().optional(),
  shadow: z.boolean().optional(),
  bgPillColor: optionalHexColor,
  bgPillOpacity: z.number().finite().min(0).max(1).optional(),
  role: z
    .enum(['category', 'heading', 'recipient', 'message', 'senderLabel', 'sender', 'custom'])
    .optional(),
});

const cardPhotoElementSchema = z.object({
  ...baseElementFields,
  type: z.literal('photo'),
  src: z
    .string()
    .max(2_800_000, 'Uploaded photo is too large (max 2 MB).')
    .refine(
      (val) =>
        val.startsWith('data:image/jpeg;base64,') ||
        val.startsWith('data:image/png;base64,') ||
        val.startsWith('data:image/webp;base64,'),
      'Photo must be a JPEG, PNG, or WebP image.',
    )
    .refine(
      (val) => estimateBase64DecodedBytes(val) <= MAX_CARD_PHOTO_BYTES,
      'Uploaded photo exceeds the 2 MB limit.',
    ),
  borderRadius: z.number().finite().min(0).max(300),
  borderWidth: z.number().finite().min(0).max(24),
  borderColor: hexColorSchema,
  cropZoom: z.number().finite().min(1).max(3),
  cropOffsetX: z.number().finite().min(-1).max(1),
  cropOffsetY: z.number().finite().min(-1).max(1),
  shadow: z.boolean().optional(),
});

const cardStickerElementSchema = z.object({
  ...baseElementFields,
  type: z.literal('sticker'),
  stickerId: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(60),
  tint: optionalHexColor,
});

export const cardSceneSchema = z.object({
  version: z.literal(2),
  width: z.literal(600),
  height: z.literal(800),
  background: cardBackgroundSchema,
  elements: z
    .array(
      z.discriminatedUnion('type', [
        cardTextElementSchema,
        cardPhotoElementSchema,
        cardStickerElementSchema,
      ]),
    )
    .max(40, 'A card can contain up to 40 elements.'),
});

export const cardInputSchema = z.object({
  birthdayId: z.union([z.coerce.number().int().positive(), z.null()]).optional().default(null),
  title: z.string().trim().min(1, 'Enter a card title.').max(120),
  category: z.enum(CARD_CATEGORIES as [string, ...string[]]),
  templateId: z.string().trim().min(1).max(80),
  recipientName: z.string().trim().min(1, 'Enter the recipient name.').max(120),
  senderName: z.string().trim().max(120).optional().default(''),
  message: z.string().trim().min(1, 'Write a birthday message.').max(1500),
  bgColor: hexColorSchema.default('#fff1f2'),
  accentColor: hexColorSchema.default('#e11d48'),
  textColor: hexColorSchema.default('#1f1629'),
  fontFamily: z.string().trim().min(1).max(120).default('Plus Jakarta Sans'),
  decorations: z.array(z.string().trim().max(32)).max(16).optional().default([]),
  photoDataUrl: safeImageDataUrl,
  scene: cardSceneSchema.nullable().optional(),
});

export const cardWhatsappLinkSchema = z.object({
  phone: optionalShortText(40),
  messageOverride: z.string().trim().max(1000).optional(),
});

export const surpriseInputSchema = z.object({
  birthdayId: z.coerce.number().int().positive(),
  cardId: z.union([z.coerce.number().int().positive(), z.null()]).optional().default(null),
  surpriseType: z.enum([
    'cake_reminder',
    'gift_reminder',
    'scheduled_wish',
    'whatsapp_reminder',
  ]),
  title: z.string().trim().min(1, 'Enter a surprise title.').max(140),
  message: z.string().trim().max(1000).optional().default(''),
  recipientWhatsapp: optionalShortText(40),
  whatsappConsent: z.boolean().optional().default(false),
  scheduledFor: z.string().datetime({ offset: true, error: 'Pick a valid date and time.' }),
  timezone: z.string().trim().refine((tz) => isValidTimezone(tz), {
    message: 'Select a valid IANA timezone.',
  }),
});

export const surpriseStatusSchema = z.object({
  status: z.enum(['scheduled', 'cancelled']),
});

export const geocodeQuerySchema = z.object({
  address: z.string().trim().min(2).max(240).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

function parseValidDateString(raw: string): string | null {
  const maxYear = getCurrentYear();
  const trimmed = raw.trim();
  // Accept YYYY-MM-DD directly
  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (year < 1900 || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (
      candidate.getUTCFullYear() !== year ||
      candidate.getUTCMonth() !== month - 1 ||
      candidate.getUTCDate() !== day
    ) {
      return null;
    }
    return trimmed;
  }

  // Accept full ISO 8601 date-time string and normalize to YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const year = parsed.getUTCFullYear();
      if (year >= 1900 && year <= maxYear) {
        return parsed.toISOString().slice(0, 10);
      }
    }
  }

  return null;
}

export const entryInputSchema = z.object({
  name: z
    .string({ error: 'Name must be a string.' })
    .trim()
    .min(1, 'Please enter a name.')
    .max(120, 'Name must be 120 characters or fewer.'),
  dateOfBirth: z
    .string({ error: 'Date of birth is required.' })
    .trim()
    .refine((val) => parseValidDateString(val) !== null, {
      message: 'Enter a valid date of birth in YYYY-MM-DD format (between 1900 and the current year).',
    })
    .transform((val) => parseValidDateString(val)!),
  relationship: z
    .string({ error: 'Relationship must be a string.' })
    .trim()
    .min(1, 'Please select or enter a relationship.')
    .max(80, 'Relationship must be 80 characters or fewer.'),
  personalNote: z
    .string({ error: 'Personal note must be a string.' })
    .trim()
    .max(2000, 'Personal note must be 2000 characters or fewer.')
    .optional()
    .default(''),
});
