import { useEffect, useMemo, useRef } from 'react';
import { CARD_CANVAS_HEIGHT, CARD_CANVAS_WIDTH, resolveCardScene } from '../shared/cardScene';
import {
  drawCardSceneToCanvas,
  preloadSceneImages,
  waitForSceneFontsReady,
  type CardRenderData,
} from '../lib/cardExport';

interface CardCanvasPreviewProps {
  card: CardRenderData;
  compact?: boolean;
}

/**
 * Renders the exact same Canvas 2D scene used for PNG export so gallery templates,
 * saved cards, and public share pages match the exported PNG pixel-for-pixel.
 */
export function CardCanvasPreview({ card, compact = false }: CardCanvasPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scene = useMemo(() => resolveCardScene(card), [card]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let active = true;

    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const targetW = Math.round((compact ? 320 : 480) * dpr);
    const targetH = Math.round(targetW * (CARD_CANVAS_HEIGHT / CARD_CANVAS_WIDTH));
    canvas.width = targetW;
    canvas.height = targetH;

    const draw = (imageMap?: Map<string, HTMLImageElement>) => {
      if (!active || !canvasRef.current) return;
      const ctx =
        canvasRef.current.getContext('2d', { colorSpace: 'srgb' }) ??
        canvasRef.current.getContext('2d');
      if (!ctx) return;
      drawCardSceneToCanvas(ctx, scene, targetW, targetH, imageMap);
    };

    // Immediate paint with cached assets, then crisp repaint once fonts & images finish loading
    draw();
    Promise.all([waitForSceneFontsReady(scene, 1800), preloadSceneImages(scene)])
      .then(([, imageMap]) => draw(imageMap))
      .catch(() => {
        // Keep initial paint on transient asset failure
      });

    return () => {
      active = false;
    };
  }, [scene, compact]);

  return (
    <div
      className={`relative mx-auto overflow-hidden rounded-3xl border border-[#f1dfe7] bg-white shadow-lg ${
        compact ? 'aspect-[3/4] w-full' : 'aspect-[3/4] w-full max-w-[440px]'
      }`}
    >
      <canvas
        ref={canvasRef}
        aria-label={`Birthday card for ${card.recipientName || 'Friend'}`}
        className="block h-full w-full"
      />
    </div>
  );
}
