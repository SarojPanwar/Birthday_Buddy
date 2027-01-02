import { useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import {
  CARD_CANVAS_HEIGHT,
  CARD_CANVAS_WIDTH,
  clamp,
  type CardElement,
  type CardScene,
} from '../shared/cardScene';
import {
  drawCardSceneToCanvas,
  preloadSceneImages,
  waitForSceneFontsReady,
} from '../lib/cardExport';

interface CardSceneEditorCanvasProps {
  scene: CardScene;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChangeScene: (next: CardScene) => void;
  onCommitScene: (next: CardScene) => void;
  onDoubleClickText?: (id: string) => void;
}

type InteractionMode =
  | {
      kind: 'drag';
      elementId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      moved: boolean;
    }
  | {
      kind: 'resize';
      elementId: string;
      corner: 'nw' | 'ne' | 'sw' | 'se';
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      rotationRad: number;
      lockAspect: boolean;
      moved: boolean;
    }
  | {
      kind: 'rotate';
      elementId: string;
      centerClientX: number;
      centerClientY: number;
      startAngleRad: number;
      origRotation: number;
      moved: boolean;
    };

/**
 * Interactive WYSIWYG card canvas powered by the exact same Canvas 2D renderer used
 * for PNG export. Selection borders, rotation handles, and snap guides live purely in
 * a separate DOM overlay so they are never painted into exported images.
 */
export function CardSceneEditorCanvas({
  scene,
  selectedId,
  onSelect,
  onChangeScene,
  onCommitScene,
  onDoubleClickText,
}: CardSceneEditorCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const interactionRef = useRef<InteractionMode | null>(null);
  const latestSceneRef = useRef<CardScene>(scene);
  const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);
  const [liveAngle, setLiveAngle] = useState<number | null>(null);

  latestSceneRef.current = scene;

  // Preload fonts & images whenever assets change
  useEffect(() => {
    let active = true;
    const render = () => {
      if (!active || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      const targetW = Math.round(CARD_CANVAS_WIDTH * dpr);
      const targetH = Math.round(CARD_CANVAS_HEIGHT * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d', { colorSpace: 'srgb' }) ?? canvas.getContext('2d');
      if (!ctx) return;
      drawCardSceneToCanvas(ctx, latestSceneRef.current, targetW, targetH, imageMapRef.current);
    };

    render();
    Promise.all([waitForSceneFontsReady(scene, 1800), preloadSceneImages(scene)])
      .then(([, map]) => {
        if (!active) return;
        imageMapRef.current = map;
        render();
      })
      .catch(() => {
        // Keep current canvas render
      });

    return () => {
      active = false;
    };
  }, [scene]);

  const getStageScale = () => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return { scaleX: 1, scaleY: 1, rect: null };
    return {
      scaleX: CARD_CANVAS_WIDTH / rect.width,
      scaleY: CARD_CANVAS_HEIGHT / rect.height,
      rect,
    };
  };

  const updateElement = (elId: string, patch: Partial<CardElement>, commit: boolean) => {
    const current = latestSceneRef.current;
    const next: CardScene = {
      ...current,
      elements: current.elements.map((item) =>
        item.id === elId ? ({ ...item, ...patch } as CardElement) : item,
      ),
    };
    latestSceneRef.current = next;
    onChangeScene(next);
    if (commit) onCommitScene(next);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const mode = interactionRef.current;
    if (!mode) return;
    e.preventDefault();

    const { scaleX, scaleY } = getStageScale();

    if (mode.kind === 'drag') {
      const dx = (e.clientX - mode.startClientX) * scaleX;
      const dy = (e.clientY - mode.startClientY) * scaleY;
      let nx = clamp(mode.origX + dx, -80, CARD_CANVAS_WIDTH + 80);
      let ny = clamp(mode.origY + dy, -80, CARD_CANVAS_HEIGHT + 80);

      // Gentle magnetic center snap guides
      const nearCenterX = Math.abs(nx - CARD_CANVAS_WIDTH / 2) < 8;
      const nearCenterY = Math.abs(ny - CARD_CANVAS_HEIGHT / 2) < 8;
      if (nearCenterX) nx = CARD_CANVAS_WIDTH / 2;
      if (nearCenterY) ny = CARD_CANVAS_HEIGHT / 2;
      setSnapX(nearCenterX);
      setSnapY(nearCenterY);

      mode.moved = mode.moved || Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5;
      updateElement(mode.elementId, { x: Math.round(nx), y: Math.round(ny) }, false);
    } else if (mode.kind === 'resize') {
      const dx = (e.clientX - mode.startClientX) * scaleX;
      const dy = (e.clientY - mode.startClientY) * scaleY;

      // Project screen delta into the element's rotated local frame
      const cos = Math.cos(-mode.rotationRad);
      const sin = Math.sin(-mode.rotationRad);
      const localDx = dx * cos - dy * sin;
      const localDy = dx * sin + dy * cos;

      const signX = mode.corner === 'ne' || mode.corner === 'se' ? 1 : -1;
      const signY = mode.corner === 'sw' || mode.corner === 'se' ? 1 : -1;

      let newW = clamp(mode.origW + signX * localDx * 2, 32, 900);
      let newH = clamp(mode.origH + signY * localDy * 2, 24, 900);

      if (mode.lockAspect) {
        const aspect = mode.origW / Math.max(1, mode.origH);
        const factorW = newW / Math.max(1, mode.origW);
        const factorH = newH / Math.max(1, mode.origH);
        const uniform = Math.abs(factorW - 1) >= Math.abs(factorH - 1) ? factorW : factorH;
        newW = clamp(mode.origW * uniform, 32, 900);
        newH = clamp(newW / aspect, 24, 900);
      }

      mode.moved = mode.moved || Math.abs(localDx) > 1 || Math.abs(localDy) > 1;
      updateElement(
        mode.elementId,
        {
          width: Math.round(newW),
          height: Math.round(newH),
        },
        false,
      );
    } else if (mode.kind === 'rotate') {
      const currentAngle = Math.atan2(
        e.clientY - mode.centerClientY,
        e.clientX - mode.centerClientX,
      );
      const deltaDeg = ((currentAngle - mode.startAngleRad) * 180) / Math.PI;
      let nextDeg = mode.origRotation + deltaDeg;
      // Wrap into -180..180
      while (nextDeg > 180) nextDeg -= 360;
      while (nextDeg < -180) nextDeg += 360;

      // Soft snap to cardinal/45° angles within 4°
      for (const target of [-180, -135, -90, -45, 0, 45, 90, 135, 180]) {
        if (Math.abs(nextDeg - target) < 4) {
          nextDeg = target === 180 ? 180 : target;
          break;
        }
      }

      mode.moved = true;
      const rounded = Math.round(nextDeg);
      setLiveAngle(rounded);
      updateElement(mode.elementId, { rotation: rounded }, false);
    }
  };

  const handlePointerUp = () => {
    const mode = interactionRef.current;
    interactionRef.current = null;
    setSnapX(false);
    setSnapY(false);
    setLiveAngle(null);
    if (mode?.moved) {
      onCommitScene(latestSceneRef.current);
    }
  };

  const startDrag = (e: React.PointerEvent, el: CardElement) => {
    e.stopPropagation();
    onSelect(el.id);
    stageRef.current?.setPointerCapture?.(e.pointerId);
    interactionRef.current = {
      kind: 'drag',
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.x,
      origY: el.y,
      moved: false,
    };
  };

  const startResize = (
    e: React.PointerEvent,
    el: CardElement,
    corner: 'nw' | 'ne' | 'sw' | 'se',
  ) => {
    e.stopPropagation();
    stageRef.current?.setPointerCapture?.(e.pointerId);
    interactionRef.current = {
      kind: 'resize',
      elementId: el.id,
      corner,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.x,
      origY: el.y,
      origW: el.width,
      origH: el.height,
      rotationRad: (el.rotation * Math.PI) / 180,
      lockAspect: el.type === 'sticker' || e.shiftKey,
      moved: false,
    };
  };

  const startRotate = (e: React.PointerEvent, el: CardElement) => {
    e.stopPropagation();
    const { rect } = getStageScale();
    if (!rect) return;
    const centerClientX = rect.left + (el.x / CARD_CANVAS_WIDTH) * rect.width;
    const centerClientY = rect.top + (el.y / CARD_CANVAS_HEIGHT) * rect.height;
    stageRef.current?.setPointerCapture?.(e.pointerId);
    interactionRef.current = {
      kind: 'rotate',
      elementId: el.id,
      centerClientX,
      centerClientY,
      startAngleRad: Math.atan2(e.clientY - centerClientY, e.clientX - centerClientX),
      origRotation: el.rotation || 0,
      moved: false,
    };
  };

  const selectedEl = scene.elements.find((el) => el.id === selectedId) ?? null;

  return (
    <div
      ref={stageRef}
      onPointerDown={() => onSelect(null)}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative mx-auto aspect-[3/4] w-full max-w-[440px] select-none rounded-3xl border border-[#f1dfe7] bg-white shadow-xl"
      style={{ touchAction: 'none' }}
    >
      {/* Pure Canvas — never contains selection borders or handles */}
      <div className="pointer-events-none h-full w-full overflow-hidden rounded-[inherit]">
        <canvas
          ref={canvasRef}
          aria-label="Interactive birthday card canvas"
          className="pointer-events-none block h-full w-full"
        />
      </div>

      {/* Snap guides overlay (editor only) */}
      {snapX && (
        <div className="pointer-events-none absolute inset-y-0 left-1/2 z-30 w-px -translate-x-1/2 bg-[#ec4899]/80" />
      )}
      {snapY && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-30 h-px -translate-y-1/2 bg-[#ec4899]/80" />
      )}

      {/* Hit targets in exact back-to-front layer order */}
      {scene.elements.map((el) => {
        const leftPct = (el.x / CARD_CANVAS_WIDTH) * 100;
        const topPct = (el.y / CARD_CANVAS_HEIGHT) * 100;
        const widthPct = (el.width / CARD_CANVAS_WIDTH) * 100;
        const heightPct = (el.height / CARD_CANVAS_HEIGHT) * 100;
        const isSelected = el.id === selectedId;

        return (
          <div
            key={el.id}
            onPointerDown={(e) => startDrag(e, el)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (el.type === 'text') onDoubleClickText?.(el.id);
            }}
            className={`absolute cursor-move ${isSelected ? 'z-20' : 'z-10'}`}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
              transform: `translate(-50%, -50%) rotate(${el.rotation || 0}deg)`,
            }}
            title={
              el.type === 'text'
                ? 'Drag to move, double-click to edit text'
                : el.type === 'photo'
                  ? 'Drag to move photo'
                  : `Drag to move ${el.label}`
            }
          >
            {isSelected && (
              <>
                <div className="pointer-events-none absolute inset-0 rounded-lg border-2 border-[#e11d48] shadow-[0_0_0_1px_rgba(255,255,255,0.85)]" />

                {/* Rotation handle */}
                <div className="pointer-events-none absolute -top-7 left-1/2 h-5 w-0.5 -translate-x-1/2 bg-[#e11d48]" />
                <button
                  type="button"
                  aria-label="Rotate element"
                  onPointerDown={(e) => startRotate(e, el)}
                  className="absolute -top-11 left-1/2 flex h-7 w-7 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border-2 border-[#e11d48] bg-white text-[#e11d48] shadow-md active:cursor-grabbing"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>

                {/* Live angle badge while rotating */}
                {liveAngle !== null && (
                  <span className="pointer-events-none absolute -top-[72px] left-1/2 -translate-x-1/2 rounded-md bg-[#1f1629] px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                    {liveAngle}°
                  </span>
                )}

                {/* Corner resize handles */}
                {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                  const posClass =
                    corner === 'nw'
                      ? '-left-2 -top-2 cursor-nwse-resize'
                      : corner === 'ne'
                        ? '-right-2 -top-2 cursor-nesw-resize'
                        : corner === 'sw'
                          ? '-bottom-2 -left-2 cursor-nesw-resize'
                          : '-bottom-2 -right-2 cursor-nwse-resize';
                  return (
                    <button
                      key={corner}
                      type="button"
                      aria-label={`Resize ${corner}`}
                      onPointerDown={(e) => startResize(e, el, corner)}
                      className={`absolute h-5 w-5 rounded-full border-2 border-[#e11d48] bg-white shadow-sm sm:h-4 sm:w-4 ${posClass}`}
                    />
                  );
                })}
              </>
            )}
          </div>
        );
      })}

      {/* Subtle hint only when nothing is selected */}
      {!selectedEl && (
        <div className="pointer-events-none absolute bottom-2.5 left-1/2 max-w-[92%] -translate-x-1/2 truncate whitespace-nowrap rounded-full bg-[#1f1629]/70 px-3 py-1 text-[10px] font-semibold text-white/95 backdrop-blur-sm sm:max-w-none">
          Tap any text, photo, or sticker to move, resize, or rotate
        </div>
      )}
    </div>
  );
}
