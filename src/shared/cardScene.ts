import { getTemplateById, type CardTemplate } from './cardTemplates.ts';

export const CARD_CANVAS_WIDTH = 600;
export const CARD_CANVAS_HEIGHT = 800;
export const CARD_EXPORT_SCALE = 2; // 1200 x 1600 crisp lossless PNG

export type CardBackgroundType = 'solid' | 'gradient' | 'image';
export type CardGradientDirection = 'vertical' | 'horizontal' | 'diagonal' | 'radial';

export interface CardBackground {
  type: CardBackgroundType;
  color: string;
  gradientFrom: string;
  gradientTo: string;
  gradientVia?: string | null;
  gradientDirection: CardGradientDirection;
  imageDataUrl?: string | null;
  imageFit: 'cover' | 'contain';
  imageOpacity: number; // 0.1..1
  showFrame: boolean;
  frameColor: string;
  showTopRibbon: boolean;
}

export interface CardElementBase {
  id: string;
  type: 'text' | 'photo' | 'sticker';
  x: number; // center X (0..600)
  y: number; // center Y (0..800)
  width: number; // box width in logical units
  height: number; // box height in logical units
  rotation: number; // degrees (-180..180)
  opacity: number; // 0.05..1
}

export type CardTextRole =
  | 'category'
  | 'heading'
  | 'recipient'
  | 'message'
  | 'senderLabel'
  | 'sender'
  | 'custom';

export interface CardTextElement extends CardElementBase {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number; // 10..120
  fontWeight: 400 | 500 | 600 | 700 | 800;
  fontStyle: 'normal' | 'italic';
  textAlign: 'left' | 'center' | 'right';
  letterSpacing: number; // -2..14
  lineHeight: number; // 0.9..2.2
  color: string;
  uppercase?: boolean;
  shadow?: boolean;
  bgPillColor?: string | null;
  bgPillOpacity?: number;
  role?: CardTextRole;
}

export interface CardPhotoElement extends CardElementBase {
  type: 'photo';
  src: string;
  borderRadius: number; // 0..300
  borderWidth: number; // 0..24
  borderColor: string;
  cropZoom: number; // 1..3
  cropOffsetX: number; // -1..1
  cropOffsetY: number; // -1..1
  shadow?: boolean;
}

export interface CardStickerElement extends CardElementBase {
  type: 'sticker';
  stickerId: string;
  label: string;
  tint?: string | null;
}

export type CardElement = CardTextElement | CardPhotoElement | CardStickerElement;

export interface CardScene {
  version: 2;
  width: typeof CARD_CANVAS_WIDTH;
  height: typeof CARD_CANVAS_HEIGHT;
  background: CardBackground;
  elements: CardElement[];
}

export interface CardGradientPreset {
  id: string;
  name: string;
  from: string;
  via?: string;
  to: string;
  direction: CardGradientDirection;
  textColor: string;
  accentColor: string;
}

export const CARD_GRADIENT_PRESETS: CardGradientPreset[] = [
  {
    id: 'sunset-fiesta',
    name: 'Sunset Fiesta',
    from: '#ff9a9e',
    via: '#fecfef',
    to: '#ffe8d6',
    direction: 'diagonal',
    textColor: '#2d1124',
    accentColor: '#e11d48',
  },
  {
    id: 'peach-glow',
    name: 'Peach Glow',
    from: '#ffecd2',
    to: '#fcb69f',
    direction: 'diagonal',
    textColor: '#3a1a0e',
    accentColor: '#ea580c',
  },
  {
    id: 'berry-velvet',
    name: 'Berry Velvet',
    from: '#4c1d95',
    via: '#9d174d',
    to: '#e11d48',
    direction: 'diagonal',
    textColor: '#ffffff',
    accentColor: '#fde047',
  },
  {
    id: 'midnight-gold',
    name: 'Midnight Gold',
    from: '#0f172a',
    via: '#1e1b4b',
    to: '#3b0764',
    direction: 'vertical',
    textColor: '#fffbeb',
    accentColor: '#fbbf24',
  },
  {
    id: 'ocean-mint',
    name: 'Ocean Mint',
    from: '#ccfbf1',
    via: '#e0f2fe',
    to: '#ede9fe',
    direction: 'diagonal',
    textColor: '#0f2f3c',
    accentColor: '#0284c7',
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    from: '#fef08a',
    via: '#fed7aa',
    to: '#fecdd3',
    direction: 'vertical',
    textColor: '#331c0d',
    accentColor: '#dc2626',
  },
  {
    id: 'aurora-bloom',
    name: 'Aurora Bloom',
    from: '#f43f5e',
    via: '#f97316',
    to: '#facc15',
    direction: 'diagonal',
    textColor: '#ffffff',
    accentColor: '#ffffff',
  },
  {
    id: 'lavender-dream',
    name: 'Lavender Dream',
    from: '#f3e8ff',
    via: '#fae8ff',
    to: '#ffe4e6',
    direction: 'radial',
    textColor: '#2e1065',
    accentColor: '#9333ea',
  },
];

export type StickerCategory =
  | 'Balloons'
  | 'Cakes'
  | 'Hearts'
  | 'Stars'
  | 'Gifts'
  | 'Flowers'
  | 'Candles'
  | 'Confetti';

export interface StickerCatalogItem {
  id: string;
  label: string;
  category: StickerCategory;
  defaultSize: number;
  defaultTint: string;
}

export const STICKER_CATEGORIES: StickerCategory[] = [
  'Balloons',
  'Cakes',
  'Hearts',
  'Stars',
  'Gifts',
  'Flowers',
  'Candles',
  'Confetti',
];

export const STICKER_CATALOG: StickerCatalogItem[] = [
  { id: 'balloon-ruby', label: 'Ruby Balloon', category: 'Balloons', defaultSize: 104, defaultTint: '#f43f5e' },
  { id: 'balloon-gold', label: 'Gold Balloon', category: 'Balloons', defaultSize: 104, defaultTint: '#f59e0b' },
  { id: 'balloon-sky', label: 'Sky Balloon', category: 'Balloons', defaultSize: 104, defaultTint: '#0ea5e9' },
  { id: 'balloon-bouquet', label: 'Balloon Trio', category: 'Balloons', defaultSize: 130, defaultTint: '#ec4899' },
  { id: 'cake-tier', label: 'Birthday Cake', category: 'Cakes', defaultSize: 126, defaultTint: '#fb7185' },
  { id: 'cupcake', label: 'Cupcake', category: 'Cakes', defaultSize: 96, defaultTint: '#f472b6' },
  { id: 'heart-gloss', label: 'Heart', category: 'Hearts', defaultSize: 88, defaultTint: '#e11d48' },
  { id: 'hearts-pair', label: 'Double Hearts', category: 'Hearts', defaultSize: 106, defaultTint: '#ec4899' },
  { id: 'star-gold', label: 'Golden Star', category: 'Stars', defaultSize: 86, defaultTint: '#facc15' },
  { id: 'sparkles', label: 'Sparkles', category: 'Stars', defaultSize: 96, defaultTint: '#f59e0b' },
  { id: 'crown', label: 'Birthday Crown', category: 'Stars', defaultSize: 106, defaultTint: '#eab308' },
  { id: 'gift-box', label: 'Gift Box', category: 'Gifts', defaultSize: 112, defaultTint: '#ec4899' },
  { id: 'ribbon-bow', label: 'Ribbon Bow', category: 'Gifts', defaultSize: 102, defaultTint: '#e11d48' },
  { id: 'party-hat', label: 'Party Hat', category: 'Gifts', defaultSize: 106, defaultTint: '#8b5cf6' },
  { id: 'flower-bloom', label: 'Blossom', category: 'Flowers', defaultSize: 96, defaultTint: '#f472b6' },
  { id: 'flower-rose', label: 'Rose Bouquet', category: 'Flowers', defaultSize: 116, defaultTint: '#e11d48' },
  { id: 'candle-single', label: 'Birthday Candle', category: 'Candles', defaultSize: 96, defaultTint: '#f97316' },
  { id: 'candles-trio', label: 'Candle Trio', category: 'Candles', defaultSize: 112, defaultTint: '#ec4899' },
  { id: 'confetti-burst', label: 'Confetti Burst', category: 'Confetti', defaultSize: 132, defaultTint: '#f59e0b' },
  { id: 'party-popper', label: 'Party Popper', category: 'Confetti', defaultSize: 108, defaultTint: '#f97316' },
  { id: 'confetti-ribbon', label: 'Streamer Swirl', category: 'Confetti', defaultSize: 120, defaultTint: '#0ea5e9' },
];

export const STICKER_MAP: Record<string, StickerCatalogItem> = Object.fromEntries(
  STICKER_CATALOG.map((item) => [item.id, item]),
);

const LEGACY_DECORATION_TO_STICKER: Record<string, string> = {
  Balloons: 'balloon-bouquet',
  Confetti: 'confetti-burst',
  Cake: 'cake-tier',
  Sparkles: 'sparkles',
  Hearts: 'hearts-pair',
  Stars: 'star-gold',
  Flowers: 'flower-bloom',
  Ribbon: 'ribbon-bow',
};

export function createElementId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export interface LegacyCardFields {
  title: string;
  category: string;
  templateId?: string;
  recipientName: string;
  senderName: string;
  message: string;
  bgColor: string;
  accentColor: string;
  textColor: string;
  fontFamily: string;
  decorations: string[];
  photoDataUrl: string | null;
}

/**
 * Generates vibrant, harmonious sticker placements for any template or legacy card
 * so balloons, cakes, sparkles, and confetti sit freely around the frame rather than
 * in a single stiff row.
 */
function buildStarterStickers(
  decorations: string[],
  accentColor: string,
): CardStickerElement[] {
  const uniqueIds = decorations
    .map((d) => LEGACY_DECORATION_TO_STICKER[d])
    .filter((v): v is string => Boolean(v));
  const list = uniqueIds.length > 0 ? uniqueIds.slice(0, 4) : ['sparkles', 'balloon-ruby'];

  const slots = [
    { x: 96, y: 122, size: 96, rot: -12 },
    { x: 504, y: 126, size: 96, rot: 11 },
    { x: 94, y: 690, size: 88, rot: -8 },
    { x: 506, y: 688, size: 92, rot: 10 },
  ];

  return list.map((stickerId, idx) => {
    const meta = STICKER_MAP[stickerId] ?? STICKER_CATALOG[0];
    const slot = slots[idx % slots.length];
    return {
      id: `stk-${stickerId}-${idx}`,
      type: 'sticker',
      stickerId: meta.id,
      label: meta.label,
      tint: idx === 0 ? accentColor : meta.defaultTint,
      x: slot.x,
      y: slot.y,
      width: slot.size,
      height: slot.size,
      rotation: slot.rot,
      opacity: 1,
    };
  });
}

function buildBackgroundFromTemplate(
  fields: LegacyCardFields,
  tpl?: CardTemplate,
): CardBackground {
  const isDark = isDarkHex(fields.bgColor);
  const gradientTo = tpl?.secondaryColor
    ? mixHex(fields.bgColor, tpl.secondaryColor, isDark ? 0.35 : 0.24)
    : mixHex(fields.bgColor, fields.accentColor, isDark ? 0.28 : 0.16);

  return {
    type: tpl && tpl.pattern !== 'minimal' ? 'gradient' : 'solid',
    color: fields.bgColor || '#fff1f2',
    gradientFrom: fields.bgColor || '#fff1f2',
    gradientVia: null,
    gradientTo,
    gradientDirection: 'diagonal',
    imageDataUrl: null,
    imageFit: 'cover',
    imageOpacity: 1,
    showFrame: true,
    frameColor: fields.accentColor || '#e11d48',
    showTopRibbon: true,
  };
}

export function isDarkHex(hex: string): boolean {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

export function mixHex(hexA: string, hexB: string, ratio: number): string {
  const a = (hexA || '#ffffff').replace('#', '');
  const b = (hexB || '#e11d48').replace('#', '');
  if (a.length !== 6 || b.length !== 6) return hexA || '#fff1f2';
  const t = clamp(ratio, 0, 1);
  const lerp = (i: number) => {
    const va = parseInt(a.slice(i, i + 2), 16);
    const vb = parseInt(b.slice(i, i + 2), 16);
    return Math.round(va + (vb - va) * t)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${lerp(0)}${lerp(2)}${lerp(4)}`;
}

/**
 * Converts a legacy card record (or template) into a full editable V2 CardScene.
 */
export function buildSceneFromLegacyCard(fields: LegacyCardFields): CardScene {
  const tpl = fields.templateId ? getTemplateById(fields.templateId) : undefined;
  const fontFamily = fields.fontFamily || 'Plus Jakarta Sans';
  const accent = fields.accentColor || '#e11d48';
  const textColor = fields.textColor || '#1f1629';
  const hasPhoto = Boolean(fields.photoDataUrl);

  const elements: CardElement[] = [
    ...buildStarterStickers(fields.decorations ?? [], accent),
    {
      id: 'txt-category',
      type: 'text',
      role: 'category',
      text: (fields.category || 'Birthday').toUpperCase(),
      x: 300,
      y: 96,
      width: 340,
      height: 36,
      rotation: 0,
      opacity: 1,
      fontFamily,
      fontSize: 13,
      fontWeight: 700,
      fontStyle: 'normal',
      textAlign: 'center',
      letterSpacing: 3,
      lineHeight: 1.2,
      color: accent,
      uppercase: true,
    },
    {
      id: 'txt-heading',
      type: 'text',
      role: 'heading',
      text: 'Happy Birthday,',
      x: 300,
      y: 152,
      width: 480,
      height: 64,
      rotation: 0,
      opacity: 1,
      fontFamily,
      fontSize: 40,
      fontWeight: 800,
      fontStyle: 'normal',
      textAlign: 'center',
      letterSpacing: -0.5,
      lineHeight: 1.12,
      color: textColor,
    },
    {
      id: 'txt-recipient',
      type: 'text',
      role: 'recipient',
      text: `${fields.recipientName || 'Friend'}!`,
      x: 300,
      y: 210,
      width: 490,
      height: 66,
      rotation: 0,
      opacity: 1,
      fontFamily,
      fontSize: 42,
      fontWeight: 800,
      fontStyle: 'normal',
      textAlign: 'center',
      letterSpacing: -0.5,
      lineHeight: 1.12,
      color: accent,
    },
  ];

  if (hasPhoto && fields.photoDataUrl) {
    elements.push({
      id: 'photo-main',
      type: 'photo',
      src: fields.photoDataUrl,
      x: 300,
      y: 358,
      width: 340,
      height: 216,
      rotation: 0,
      opacity: 1,
      borderRadius: 24,
      borderWidth: 4,
      borderColor: accent,
      cropZoom: 1,
      cropOffsetX: 0,
      cropOffsetY: 0,
      shadow: true,
    });
  }

  elements.push(
    {
      id: 'txt-message',
      type: 'text',
      role: 'message',
      text: fields.message || 'Write a heartfelt message to make their day shine.',
      x: 300,
      y: hasPhoto ? 548 : 422,
      width: 468,
      height: hasPhoto ? 140 : 280,
      rotation: 0,
      opacity: 1,
      fontFamily,
      fontSize: hasPhoto ? 18 : 22,
      fontWeight: 500,
      fontStyle: 'normal',
      textAlign: 'center',
      letterSpacing: 0,
      lineHeight: 1.5,
      color: textColor,
    },
    {
      id: 'txt-sender-label',
      type: 'text',
      role: 'senderLabel',
      text: 'Warm wishes from',
      x: 300,
      y: 682,
      width: 320,
      height: 28,
      rotation: 0,
      opacity: 0.78,
      fontFamily,
      fontSize: 13,
      fontWeight: 500,
      fontStyle: 'italic',
      textAlign: 'center',
      letterSpacing: 0.5,
      lineHeight: 1.2,
      color: textColor,
    },
    {
      id: 'txt-sender',
      type: 'text',
      role: 'sender',
      text: fields.senderName || 'Your friend',
      x: 300,
      y: 716,
      width: 380,
      height: 44,
      rotation: 0,
      opacity: 1,
      fontFamily,
      fontSize: 22,
      fontWeight: 700,
      fontStyle: 'normal',
      textAlign: 'center',
      letterSpacing: 0,
      lineHeight: 1.2,
      color: textColor,
    },
  );

  return {
    version: 2,
    width: CARD_CANVAS_WIDTH,
    height: CARD_CANVAS_HEIGHT,
    background: buildBackgroundFromTemplate(fields, tpl),
    elements,
  };
}

/**
 * Safely unpacks either a legacy string[] or a V2 envelope from `decorations_json`.
 */
export function parseDecorationsJson(raw: string | null | undefined): {
  decorations: string[];
  scene: CardScene | null;
} {
  if (!raw) return { decorations: [], scene: null };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return {
        decorations: parsed.filter((item): item is string => typeof item === 'string'),
        scene: null,
      };
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as { decorations?: unknown; scene?: unknown };
      const decorations = Array.isArray(obj.decorations)
        ? obj.decorations.filter((item): item is string => typeof item === 'string')
        : [];
      const scene = isValidSceneObject(obj.scene) ? (obj.scene as CardScene) : null;
      return { decorations, scene };
    }
  } catch {
    // Fallback to empty
  }
  return { decorations: [], scene: null };
}

export function serializeDecorationsJson(
  decorations: string[],
  scene?: CardScene | null,
): string {
  if (scene && scene.version === 2) {
    return JSON.stringify({
      version: 2,
      decorations,
      scene,
    });
  }
  return JSON.stringify(decorations ?? []);
}

export function isValidSceneObject(val: unknown): val is CardScene {
  if (!val || typeof val !== 'object') return false;
  const s = val as Partial<CardScene>;
  return (
    s.version === 2 &&
    s.width === CARD_CANVAS_WIDTH &&
    s.height === CARD_CANVAS_HEIGHT &&
    Boolean(s.background && typeof s.background === 'object') &&
    Array.isArray(s.elements)
  );
}

export function resolveCardScene(card: LegacyCardFields & { scene?: CardScene | null }): CardScene {
  if (card.scene && isValidSceneObject(card.scene)) {
    return card.scene;
  }
  return buildSceneFromLegacyCard(card);
}

/**
 * Syncs top-level legacy summary fields (recipientName, senderName, message, photoDataUrl)
 * from the active scene so DB list views, WhatsApp text wishes, and search stay accurate.
 */
export function extractSummaryFromScene(
  scene: CardScene,
  fallback: {
    recipientName: string;
    senderName: string;
    message: string;
    photoDataUrl: string | null;
  },
) {
  const recipientEl = scene.elements.find(
    (el): el is CardTextElement => el.type === 'text' && el.role === 'recipient',
  );
  const senderEl = scene.elements.find(
    (el): el is CardTextElement => el.type === 'text' && el.role === 'sender',
  );
  const messageEl = scene.elements.find(
    (el): el is CardTextElement => el.type === 'text' && el.role === 'message',
  );
  const photoEl = scene.elements.find((el): el is CardPhotoElement => el.type === 'photo');

  const rawRecipient = recipientEl?.text.trim().replace(/!+$/, '').trim();
  const rawSender = senderEl?.text.trim();
  const rawMessage = messageEl?.text.trim();

  return {
    recipientName: rawRecipient || fallback.recipientName || 'Friend',
    senderName: rawSender ?? fallback.senderName,
    message: rawMessage || fallback.message || 'Happy Birthday!',
    photoDataUrl: photoEl?.src ?? null,
    bgColor: scene.background.color || scene.background.gradientFrom || '#fff1f2',
  };
}
