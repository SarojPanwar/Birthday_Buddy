import { jsPDF } from 'jspdf';
import {
  CARD_CANVAS_HEIGHT,
  CARD_CANVAS_WIDTH,
  CARD_EXPORT_SCALE,
  resolveCardScene,
  type CardBackground,
  type CardElement,
  type CardPhotoElement,
  type CardScene,
  type CardStickerElement,
  type CardTextElement,
} from '../shared/cardScene.ts';
import { drawVectorSticker } from './cardStickers.ts';

export interface CardRenderData {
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
  scene?: CardScene | null;
}

const imageCache = new Map<string, HTMLImageElement>();

function resolveFontStack(fontFamily: string): string {
  const base = (fontFamily || '').trim();
  const fallback = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  if (!base) return fallback;
  return /sans-serif|serif|monospace|cursive/i.test(base) ? base : `${base}, ${fallback}`;
}

function getPrimaryFontFamilyName(fontFamily: string): string | null {
  const first = (fontFamily || '').split(',')[0]?.trim().replace(/^["']|["']$/g, '');
  if (!first || /^(sans-serif|serif|monospace|cursive|system-ui)$/i.test(first)) {
    return null;
  }
  return first;
}

/**
 * Ensures every font referenced by the scene is loaded before exporting to PNG.
 */
export async function waitForSceneFontsReady(
  scene?: CardScene | null,
  timeoutMs = 2000,
): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    const loads: Promise<unknown>[] = [document.fonts.ready];
    if (scene) {
      const requested = new Set<string>();
      for (const el of scene.elements) {
        if (el.type === 'text') {
          const name = getPrimaryFontFamilyName(el.fontFamily);
          if (name) {
            const key = `${el.fontStyle === 'italic' ? 'italic ' : ''}${el.fontWeight} 24px "${name}"`;
            if (!requested.has(key)) {
              requested.add(key);
              loads.push(document.fonts.load(key).catch(() => []));
            }
          }
        }
      }
    }
    await Promise.race([
      Promise.all(loads),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // Proceed with available system fallback fonts
  }
}

export function loadImageCached(
  src: string,
  timeoutMs = 8000,
): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (result) {
        imageCache.set(src, result);
        if (imageCache.size > 40) {
          const first = imageCache.keys().next().value;
          if (first) imageCache.delete(first);
        }
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);
    if (!/^data:|^blob:/i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

export async function preloadSceneImages(
  scene: CardScene,
): Promise<Map<string, HTMLImageElement>> {
  const urls = new Set<string>();
  if (scene.background.type === 'image' && scene.background.imageDataUrl) {
    urls.add(scene.background.imageDataUrl);
  }
  for (const el of scene.elements) {
    if (el.type === 'photo' && el.src) {
      urls.add(el.src);
    }
  }
  const map = new Map<string, HTMLImageElement>();
  await Promise.all(
    Array.from(urls).map(async (url) => {
      const img = await loadImageCached(url);
      if (img) map.set(url, img);
    }),
  );
  return map;
}

export function getCachedSceneImage(src: string | null | undefined): HTMLImageElement | null {
  if (!src) return null;
  const cached = imageCache.get(src);
  return cached && cached.complete && cached.naturalWidth > 0 ? cached : null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  bg: CardBackground,
  w: number,
  h: number,
  imageMap?: Map<string, HTMLImageElement>,
): void {
  // Always fill with explicit solid background color first to prevent dull/transparent regions
  ctx.fillStyle = bg.color || bg.gradientFrom || '#fff1f2';
  ctx.fillRect(0, 0, w, h);

  if (bg.type === 'gradient') {
    let grad: CanvasGradient;
    if (bg.gradientDirection === 'horizontal') {
      grad = ctx.createLinearGradient(0, 0, w, 0);
    } else if (bg.gradientDirection === 'vertical') {
      grad = ctx.createLinearGradient(0, 0, 0, h);
    } else if (bg.gradientDirection === 'radial') {
      grad = ctx.createRadialGradient(w * 0.5, h * 0.42, w * 0.05, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    } else {
      grad = ctx.createLinearGradient(0, 0, w, h);
    }
    grad.addColorStop(0, bg.gradientFrom || bg.color || '#fff1f2');
    if (bg.gradientVia) {
      grad.addColorStop(0.5, bg.gradientVia);
    }
    grad.addColorStop(1, bg.gradientTo || bg.color || '#ffe4e6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (bg.type === 'image' && bg.imageDataUrl) {
    const img = imageMap?.get(bg.imageDataUrl) ?? getCachedSceneImage(bg.imageDataUrl);
    if (img) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, bg.imageOpacity ?? 1));
      const scale =
        bg.imageFit === 'contain'
          ? Math.min(w / img.naturalWidth, h / img.naturalHeight)
          : Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
    }
  }

  // Festive crisp top gradient ribbon
  if (bg.showTopRibbon) {
    const ribbonGrad = ctx.createLinearGradient(0, 0, w, 0);
    ribbonGrad.addColorStop(0, '#f43f5e');
    ribbonGrad.addColorStop(0.25, '#f97316');
    ribbonGrad.addColorStop(0.5, '#facc15');
    ribbonGrad.addColorStop(0.75, '#10b981');
    ribbonGrad.addColorStop(1, '#0ea5e9');
    ctx.fillStyle = ribbonGrad;
    ctx.fillRect(0, 0, w, 12);
  }

  // Inner decorative frame
  if (bg.showFrame) {
    ctx.save();
    drawRoundedRect(ctx, 26, 32, w - 52, h - 64, 24);
    ctx.strokeStyle = bg.frameColor || '#e11d48';
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
}

function measureTextWithSpacing(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacing: number,
): number {
  if (!text) return 0;
  const base = ctx.measureText(text).width;
  if (!letterSpacing) return base;
  // Support Canvas without native letterSpacing cleanly
  const chars = Array.from(text);
  return base + Math.max(0, chars.length - 1) * letterSpacing;
}

function drawTextLineWithSpacing(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: 'left' | 'center' | 'right',
  letterSpacing: number,
): void {
  if (!letterSpacing) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }

  const chars = Array.from(text);
  const totalW = measureTextWithSpacing(ctx, text, letterSpacing);
  let cursorX = x;
  if (align === 'center') cursorX = x - totalW / 2;
  else if (align === 'right') cursorX = x - totalW;

  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    ctx.fillText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + letterSpacing;
  }
}

function wrapTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  letterSpacing: number,
): string[] {
  const safeMax = Math.max(40, maxWidth);
  const paragraphs = text.split(/\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/).filter(Boolean);
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measureTextWithSpacing(ctx, candidate, letterSpacing) <= safeMax) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawTextElement(ctx: CanvasRenderingContext2D, el: CardTextElement): void {
  const rawText = el.uppercase ? (el.text || '').toUpperCase() : el.text || '';
  if (!rawText) return;

  const fontStack = resolveFontStack(el.fontFamily);
  const stylePrefix = el.fontStyle === 'italic' ? 'italic ' : '';
  ctx.font = `${stylePrefix}${el.fontWeight} ${el.fontSize}px ${fontStack}`;
  ctx.textBaseline = 'middle';

  const padX = el.bgPillColor ? 18 : 6;
  const lines = wrapTextToWidth(ctx, rawText, el.width - padX * 2, el.letterSpacing || 0);
  const lineH = el.fontSize * (el.lineHeight || 1.25);
  const totalTextH = lines.length * lineH;

  // Optional crisp pill backdrop behind text element
  if (el.bgPillColor) {
    ctx.save();
    ctx.globalAlpha = ctx.globalAlpha * (el.bgPillOpacity ?? 0.85);
    const pillH = Math.max(el.height, totalTextH + 16);
    drawRoundedRect(ctx, -el.width / 2, -pillH / 2, el.width, pillH, 16);
    ctx.fillStyle = el.bgPillColor;
    ctx.fill();
    ctx.restore();
  }

  if (el.shadow) {
    ctx.shadowColor = 'rgba(15, 23, 42, 0.28)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;
  }

  ctx.fillStyle = el.color || '#1f1629';
  const startY = -totalTextH / 2 + lineH / 2;
  const anchorX =
    el.textAlign === 'left'
      ? -el.width / 2 + padX
      : el.textAlign === 'right'
        ? el.width / 2 - padX
        : 0;

  for (let i = 0; i < lines.length; i++) {
    drawTextLineWithSpacing(
      ctx,
      lines[i],
      anchorX,
      startY + i * lineH,
      el.textAlign || 'center',
      el.letterSpacing || 0,
    );
  }
}

function drawPhotoElement(
  ctx: CanvasRenderingContext2D,
  el: CardPhotoElement,
  imageMap?: Map<string, HTMLImageElement>,
): void {
  const halfW = el.width / 2;
  const halfH = el.height / 2;

  if (el.shadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 6;
    drawRoundedRect(ctx, -halfW, -halfH, el.width, el.height, el.borderRadius);
    ctx.fillStyle = el.borderColor || '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  const img = imageMap?.get(el.src) ?? getCachedSceneImage(el.src);
  ctx.save();
  drawRoundedRect(ctx, -halfW, -halfH, el.width, el.height, el.borderRadius);
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const baseScale = Math.max(el.width / img.naturalWidth, el.height / img.naturalHeight);
    const zoom = Math.max(1, Math.min(3, el.cropZoom || 1));
    const scale = baseScale * zoom;
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const slackX = Math.max(0, (drawW - el.width) / 2);
    const slackY = Math.max(0, (drawH - el.height) / 2);
    const offsetX = Math.max(-1, Math.min(1, el.cropOffsetX || 0)) * slackX;
    const offsetY = Math.max(-1, Math.min(1, el.cropOffsetY || 0)) * slackY;
    ctx.drawImage(img, -drawW / 2 - offsetX, -drawH / 2 - offsetY, drawW, drawH);
  } else {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(-halfW, -halfH, el.width, el.height);
  }
  ctx.restore();

  if (el.borderWidth > 0) {
    ctx.save();
    drawRoundedRect(ctx, -halfW, -halfH, el.width, el.height, el.borderRadius);
    ctx.strokeStyle = el.borderColor || '#ffffff';
    ctx.lineWidth = el.borderWidth;
    ctx.stroke();
    ctx.restore();
  }
}

function drawStickerElement(ctx: CanvasRenderingContext2D, el: CardStickerElement): void {
  drawVectorSticker(ctx, el.stickerId, el.width, el.height, el.tint);
}

/**
 * Single Source of Truth Canvas renderer used identically by:
 * - Editor live canvas
 * - Gallery & Saved card previews
 * - Public card page
 * - Final PNG preview
 * - High-res PNG / PDF export & WhatsApp image share
 * Never renders editing handles, borders, or dashboard UI.
 */
export function drawCardSceneToCanvas(
  ctx: CanvasRenderingContext2D,
  scene: CardScene,
  targetWidth: number,
  targetHeight: number,
  imageMap?: Map<string, HTMLImageElement>,
): void {
  const scaleX = targetWidth / scene.width;
  const scaleY = targetHeight / scene.height;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.scale(scaleX, scaleY);

  drawBackground(ctx, scene.background, scene.width, scene.height, imageMap);

  for (const el of scene.elements as CardElement[]) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, el.opacity ?? 1));
    ctx.translate(el.x, el.y);
    if (el.rotation) {
      ctx.rotate((el.rotation * Math.PI) / 180);
    }

    if (el.type === 'text') {
      drawTextElement(ctx, el);
    } else if (el.type === 'photo') {
      drawPhotoElement(ctx, el, imageMap);
    } else if (el.type === 'sticker') {
      drawStickerElement(ctx, el);
    }

    ctx.restore();
  }

  ctx.restore();
}

/**
 * Renders a CardScene directly to a crisp lossless PNG data URL at full export scale (1200x1600).
 */
export async function renderSceneToPngDataUrl(
  scene: CardScene,
  scale: number = CARD_EXPORT_SCALE,
): Promise<string> {
  await waitForSceneFontsReady(scene);
  const imageMap = await preloadSceneImages(scene);

  const width = Math.round(CARD_CANVAS_WIDTH * scale);
  const height = Math.round(CARD_CANVAS_HEIGHT * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx =
    canvas.getContext('2d', { colorSpace: 'srgb' }) ?? canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas exporter.');
  }

  drawCardSceneToCanvas(ctx, scene, width, height, imageMap);

  try {
    return canvas.toDataURL('image/png');
  } catch (err) {
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new Error(
        'Could not export this card because an external photo blocked image access. Try re-uploading the photo from your device.',
      );
    }
    throw new Error('Could not generate the birthday card PNG image.');
  }
}

export async function renderSceneToPngBlob(
  scene: CardScene,
  scale: number = CARD_EXPORT_SCALE,
): Promise<Blob> {
  await waitForSceneFontsReady(scene);
  const imageMap = await preloadSceneImages(scene);

  const width = Math.round(CARD_CANVAS_WIDTH * scale);
  const height = Math.round(CARD_CANVAS_HEIGHT * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx =
    canvas.getContext('2d', { colorSpace: 'srgb' }) ?? canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas exporter.');
  }

  drawCardSceneToCanvas(ctx, scene, width, height, imageMap);

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not generate the birthday card PNG image.'));
      }, 'image/png');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'SecurityError') {
        reject(
          new Error(
            'Could not export this card because an external photo blocked image access. Try re-uploading the photo from your device.',
          ),
        );
      } else {
        reject(new Error('Could not generate the birthday card PNG image.'));
      }
    }
  });
}

export async function renderSceneToPngFile(
  scene: CardScene,
  fileName: string,
  scale: number = CARD_EXPORT_SCALE,
): Promise<File> {
  const blob = await renderSceneToPngBlob(scene, scale);
  const safeName = `${fileName.replace(/[^\w-]+/g, '-').toLowerCase() || 'birthday-card'}.png`;
  return new File([blob], safeName, { type: 'image/png' });
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Legacy-compatible wrappers — all delegate directly to the unified scene renderer!
 */
export async function renderCardToPngDataUrl(card: CardRenderData): Promise<string> {
  return renderSceneToPngDataUrl(resolveCardScene(card), CARD_EXPORT_SCALE);
}

export async function downloadCardAsPng(card: CardRenderData, fileName: string): Promise<void> {
  const blob = await renderSceneToPngBlob(resolveCardScene(card), CARD_EXPORT_SCALE);
  const safeName = `${fileName.replace(/[^\w-]+/g, '-').toLowerCase() || 'birthday-card'}.png`;
  triggerBlobDownload(blob, safeName);
}

export async function renderCardToPngFile(
  card: CardRenderData,
  fileName: string,
): Promise<File> {
  return renderSceneToPngFile(resolveCardScene(card), fileName, CARD_EXPORT_SCALE);
}

export function canShareCardImageFiles(): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function' ||
    typeof File === 'undefined'
  ) {
    return false;
  }
  try {
    const probe = new File([new Uint8Array([137, 80, 78, 71])], 'card.png', {
      type: 'image/png',
    });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

/**
 * Synchronously checks whether the current browser can share this specific File via Web Share API.
 */
export function canSharePreparedFile(file: File): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/**
 * Invokes the native Web Share API synchronously with a pre-prepared PNG File so
 * mobile browsers preserve user-gesture activation. Never appends any URL.
 */
export function sharePreparedCardFile(
  file: File,
  options: { title: string; text: string },
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canSharePreparedFile(file)) {
    return Promise.resolve('unsupported');
  }

  const shareData: ShareData = {
    title: options.title,
    files: [file],
  };
  const trimmedText = options.text.trim();
  if (trimmedText) {
    shareData.text = trimmedText;
  }

  try {
    return navigator
      .share(shareData)
      .then(() => 'shared' as const)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled' as const;
        }
        throw err;
      });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return Promise.resolve('cancelled');
    }
    return Promise.reject(err);
  }
}

export async function shareCardImageViaNativeApi(
  card: CardRenderData,
  options: { fileName: string; title: string; text: string },
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canShareCardImageFiles()) {
    return 'unsupported';
  }
  const file = await renderCardToPngFile(card, options.fileName);
  return sharePreparedCardFile(file, { title: options.title, text: options.text });
}

export async function downloadCardAsPdf(card: CardRenderData, fileName: string): Promise<void> {
  const dataUrl = await renderCardToPngDataUrl(card);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2;
  const aspect = CARD_CANVAS_WIDTH / CARD_CANVAS_HEIGHT;
  let drawW = maxW;
  let drawH = drawW / aspect;
  if (drawH > maxH) {
    drawH = maxH;
    drawW = drawH * aspect;
  }
  const x = (pageW - drawW) / 2;
  const y = (pageH - drawH) / 2;
  pdf.addImage(dataUrl, 'PNG', x, y, drawW, drawH);
  pdf.save(`${fileName.replace(/[^\w-]+/g, '-').toLowerCase() || 'birthday-card'}.pdf`);
}

/**
 * Resizes an uploaded image while keeping crisp color fidelity (no dull compression).
 * Transparent PNGs remain PNG; photos save as high-quality WebP/JPEG within API size limits.
 */
export function compressPhotoToDataUrl(file: File): Promise<string> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) {
    return Promise.reject(new Error('Please upload a JPEG, PNG, or WebP photo.'));
  }
  if (file.size > 10 * 1024 * 1024) {
    return Promise.reject(new Error('Photo must be smaller than 10 MB.'));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read the selected photo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 1200;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx =
          canvas.getContext('2d', { colorSpace: 'srgb' }) ?? canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Unable to process photo.'));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        if (file.type === 'image/png') {
          const pngUrl = canvas.toDataURL('image/png');
          // Keep payload safely under backend 2.2 MB limit
          if (pngUrl.length <= 2_000_000) {
            resolve(pngUrl);
            return;
          }
        }
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
