import { useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  ImagePlus,
  Layers,
  Loader2,
  Palette,
  Plus,
  Sparkles,
  Sticker,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  CARD_GRADIENT_PRESETS,
  STICKER_CATEGORIES,
  STICKER_CATALOG,
  type CardBackground,
  type CardBackgroundType,
  type CardElement,
  type CardGradientDirection,
  type CardPhotoElement,
  type CardScene,
  type CardStickerElement,
  type CardTextElement,
  type StickerCategory,
} from '../shared/cardScene';
import { CARD_COLORS, CARD_FONTS } from '../shared/cardTemplates';
import { getStickerThumbUrl } from '../lib/cardStickers';
import type { WishLanguage, WishTone } from '../shared/types';

export type InspectorTab = 'text' | 'stickers' | 'photo' | 'background' | 'layers';

interface CardElementInspectorProps {
  scene: CardScene;
  selectedId: string | null;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onSelect: (id: string | null) => void;
  onUpdateElement: (id: string, patch: Partial<CardElement>, commit?: boolean) => void;
  onCommitScene: (next: CardScene) => void;
  onUpdateBackground: (patch: Partial<CardBackground>, commit?: boolean) => void;
  onAddText: () => void;
  onAddSticker: (stickerId: string) => void;
  onAddPhoto: (file: File) => Promise<void>;
  onUploadBackgroundImage: (file: File) => Promise<void>;
  onDuplicateElement: (id: string) => void;
  onDeleteElement: (id: string) => void;
  onMoveLayer: (id: string, direction: 'forward' | 'backward' | 'front' | 'back') => void;
  // AI wish helper
  aiTone: WishTone;
  aiLang: WishLanguage;
  aiLoading: boolean;
  onChangeAiTone: (tone: WishTone) => void;
  onChangeAiLang: (lang: WishLanguage) => void;
  onGenerateAiWish: () => Promise<void>;
}

export function CardElementInspector({
  scene,
  selectedId,
  activeTab,
  onChangeTab,
  onSelect,
  onUpdateElement,
  onCommitScene,
  onUpdateBackground,
  onAddText,
  onAddSticker,
  onAddPhoto,
  onUploadBackgroundImage,
  onDuplicateElement,
  onDeleteElement,
  onMoveLayer,
  aiTone,
  aiLang,
  aiLoading,
  onChangeAiTone,
  onChangeAiLang,
  onGenerateAiWish,
}: CardElementInspectorProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const [stickerCat, setStickerCat] = useState<'All' | StickerCategory>('All');

  const selectedEl = scene.elements.find((el) => el.id === selectedId) ?? null;

  const filteredStickers = useMemo(
    () =>
      stickerCat === 'All'
        ? STICKER_CATALOG
        : STICKER_CATALOG.filter((item) => item.category === stickerCat),
    [stickerCat],
  );

  // Quick-find primary message or selected text element
  const activeTextEl: CardTextElement | null =
    selectedEl?.type === 'text'
      ? selectedEl
      : scene.elements.find(
          (el): el is CardTextElement => el.type === 'text' && el.role === 'message',
        ) ??
        scene.elements.find((el): el is CardTextElement => el.type === 'text') ??
        null;

  const activePhotoEl: CardPhotoElement | null =
    selectedEl?.type === 'photo'
      ? selectedEl
      : scene.elements.find((el): el is CardPhotoElement => el.type === 'photo') ?? null;

  const selectedStickerEl: CardStickerElement | null =
    selectedEl?.type === 'sticker' ? selectedEl : null;

  const tabs: Array<{ id: InspectorTab; label: string; icon: React.ReactNode }> = [
    { id: 'text', label: 'Text', icon: <Type className="h-3.5 w-3.5" /> },
    { id: 'stickers', label: 'Stickers', icon: <Sticker className="h-3.5 w-3.5" /> },
    { id: 'photo', label: 'Photo', icon: <ImagePlus className="h-3.5 w-3.5" /> },
    { id: 'background', label: 'Bg', icon: <Palette className="h-3.5 w-3.5" /> },
    { id: 'layers', label: 'Layers', icon: <Layers className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Studio Tabs */}
      <div className="grid grid-cols-5 gap-1 rounded-2xl border border-[#f1dfe7] bg-[#fffbf7] p-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeTab(tab.id)}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2 text-[10px] font-bold transition sm:flex-row sm:gap-1 sm:px-2 sm:text-[11px] ${
              activeTab === tab.id
                ? 'bg-gradient-to-r from-[#e11d48] to-[#f97316] text-white shadow-sm'
                : 'text-[#6c5f79] hover:text-[#1f1629]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Selected Element Quick Bar */}
      {selectedEl && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#fbcfe8] bg-[#fdf2f8] px-3 py-2">
          <span className="truncate text-[11px] font-bold text-[#9d174d]">
            Selected:{' '}
            {selectedEl.type === 'text'
              ? `"${selectedEl.text.slice(0, 22) || 'Text'}"`
              : selectedEl.type === 'photo'
                ? 'Uploaded Photo'
                : selectedEl.label}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onMoveLayer(selectedEl.id, 'forward')}
              title="Bring forward"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg bg-white p-1.5 text-[#4a3f57] hover:text-[#e11d48]"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onMoveLayer(selectedEl.id, 'backward')}
              title="Send backward"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg bg-white p-1.5 text-[#4a3f57] hover:text-[#e11d48]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDuplicateElement(selectedEl.id)}
              title="Duplicate element"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg bg-white p-1.5 text-[#4a3f57] hover:text-[#0284c7]"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteElement(selectedEl.id)}
              title="Delete element"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg bg-white p-1.5 text-[#b42318] hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* TEXT TAB */}
      {activeTab === 'text' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onAddText}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#fff1f2] px-3 py-1.5 text-xs font-bold text-[#be123c] hover:bg-[#ffe4e6]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Text Box
            </button>

            <div className="flex items-center gap-1.5">
              <select
                value={aiTone}
                onChange={(e) => onChangeAiTone(e.target.value as WishTone)}
                className="rounded-lg border border-[#f1dfe7] bg-white px-2 py-1 text-[11px]"
              >
                <option value="emotional">Emotional</option>
                <option value="funny">Funny</option>
                <option value="formal">Formal</option>
                <option value="short">Short</option>
              </select>
              <select
                value={aiLang}
                onChange={(e) => onChangeAiLang(e.target.value as WishLanguage)}
                className="rounded-lg border border-[#f1dfe7] bg-white px-2 py-1 text-[11px]"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
              </select>
              <button
                type="button"
                onClick={() => void onGenerateAiWish()}
                disabled={aiLoading}
                className="inline-flex items-center gap-1 rounded-lg bg-[#fff1f2] px-2.5 py-1 text-[11px] font-bold text-[#e11d48] hover:bg-[#ffe4e6] disabled:opacity-60"
              >
                {aiLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                AI wish
              </button>
            </div>
          </div>

          {activeTextEl ? (
            <div className="space-y-3 rounded-2xl border border-[#f1dfe7] bg-[#fffbf7] p-3.5">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-[#4a3f57]">
                    Editing:{' '}
                    {activeTextEl.role === 'recipient'
                      ? 'Recipient Name'
                      : activeTextEl.role === 'message'
                        ? 'Birthday Message'
                        : activeTextEl.role === 'sender'
                          ? 'Sender Name'
                          : activeTextEl.role === 'heading'
                            ? 'Heading'
                            : activeTextEl.role === 'category'
                              ? 'Category Label'
                              : activeTextEl.role === 'senderLabel'
                                ? 'Sender Caption'
                                : 'Custom Text'}
                  </label>
                </div>
                <textarea
                  rows={activeTextEl.role === 'message' ? 3 : 2}
                  value={activeTextEl.text}
                  onChange={(e) =>
                    onUpdateElement(activeTextEl.id, { text: e.target.value }, false)
                  }
                  onBlur={() => onCommitScene(scene)}
                  maxLength={1500}
                  className="mt-1 w-full rounded-xl border border-[#f1dfe7] bg-white px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#4a3f57]">Font</label>
                  <select
                    value={activeTextEl.fontFamily}
                    onChange={(e) =>
                      onUpdateElement(activeTextEl.id, { fontFamily: e.target.value }, true)
                    }
                    className="mt-1 w-full rounded-lg border border-[#f1dfe7] bg-white px-2.5 py-1.5 text-xs text-[#1f1629]"
                  >
                    {CARD_FONTS.map((f) => (
                      <option key={f.label} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#4a3f57]">Weight</label>
                  <select
                    value={activeTextEl.fontWeight}
                    onChange={(e) =>
                      onUpdateElement(
                        activeTextEl.id,
                        { fontWeight: Number(e.target.value) as CardTextElement['fontWeight'] },
                        true,
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[#f1dfe7] bg-white px-2.5 py-1.5 text-xs text-[#1f1629]"
                  >
                    <option value={400}>Regular (400)</option>
                    <option value={500}>Medium (500)</option>
                    <option value={600}>SemiBold (600)</option>
                    <option value={700}>Bold (700)</option>
                    <option value={800}>ExtraBold (800)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Size</span>
                    <span className="text-[#6c5f79]">{activeTextEl.fontSize}px</span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={92}
                    value={activeTextEl.fontSize}
                    onChange={(e) =>
                      onUpdateElement(activeTextEl.id, { fontSize: Number(e.target.value) }, false)
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Opacity</span>
                    <span className="text-[#6c5f79]">
                      {Math.round((activeTextEl.opacity ?? 1) * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round((activeTextEl.opacity ?? 1) * 100)}
                    onChange={(e) =>
                      onUpdateElement(
                        activeTextEl.id,
                        { opacity: Number(e.target.value) / 100 },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Letter spacing</span>
                    <span className="text-[#6c5f79]">{activeTextEl.letterSpacing}</span>
                  </label>
                  <input
                    type="range"
                    min={-2}
                    max={12}
                    step={0.5}
                    value={activeTextEl.letterSpacing}
                    onChange={(e) =>
                      onUpdateElement(
                        activeTextEl.id,
                        { letterSpacing: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Line height</span>
                    <span className="text-[#6c5f79]">{activeTextEl.lineHeight.toFixed(2)}</span>
                  </label>
                  <input
                    type="range"
                    min={0.9}
                    max={2.1}
                    step={0.05}
                    value={activeTextEl.lineHeight}
                    onChange={(e) =>
                      onUpdateElement(
                        activeTextEl.id,
                        { lineHeight: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg border border-[#f1dfe7] bg-white p-0.5">
                  {(
                    [
                      { id: 'left', icon: <AlignLeft className="h-3.5 w-3.5" /> },
                      { id: 'center', icon: <AlignCenter className="h-3.5 w-3.5" /> },
                      { id: 'right', icon: <AlignRight className="h-3.5 w-3.5" /> },
                    ] as const
                  ).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        onUpdateElement(activeTextEl.id, { textAlign: a.id }, true)
                      }
                      className={`rounded-md p-1.5 ${
                        activeTextEl.textAlign === a.id
                          ? 'bg-[#fff1f2] text-[#e11d48]'
                          : 'text-[#6c5f79]'
                      }`}
                    >
                      {a.icon}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateElement(
                      activeTextEl.id,
                      { fontStyle: activeTextEl.fontStyle === 'italic' ? 'normal' : 'italic' },
                      true,
                    )
                  }
                  className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-bold italic sm:min-h-0 ${
                    activeTextEl.fontStyle === 'italic'
                      ? 'border-[#e11d48] bg-[#fff1f2] text-[#e11d48]'
                      : 'border-[#f1dfe7] bg-white text-[#4a3f57]'
                  }`}
                >
                  I
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateElement(
                      activeTextEl.id,
                      { uppercase: !activeTextEl.uppercase },
                      true,
                    )
                  }
                  className={`min-h-[34px] rounded-lg border px-2 py-1 text-[11px] font-bold sm:min-h-0 ${
                    activeTextEl.uppercase
                      ? 'border-[#e11d48] bg-[#fff1f2] text-[#e11d48]'
                      : 'border-[#f1dfe7] bg-white text-[#4a3f57]'
                  }`}
                >
                  AA
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateElement(activeTextEl.id, { shadow: !activeTextEl.shadow }, true)
                  }
                  className={`min-h-[34px] rounded-lg border px-2 py-1 text-[11px] font-bold sm:min-h-0 ${
                    activeTextEl.shadow
                      ? 'border-[#e11d48] bg-[#fff1f2] text-[#e11d48]'
                      : 'border-[#f1dfe7] bg-white text-[#4a3f57]'
                  }`}
                >
                  Shadow
                </button>

                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4a3f57] sm:ml-auto">
                  Color
                  <input
                    type="color"
                    value={activeTextEl.color}
                    onChange={(e) =>
                      onUpdateElement(activeTextEl.id, { color: e.target.value }, false)
                    }
                    onBlur={() => onCommitScene(scene)}
                    className="h-6 w-6 cursor-pointer rounded border-0"
                  />
                </label>

                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4a3f57]">
                  <input
                    type="checkbox"
                    checked={Boolean(activeTextEl.bgPillColor)}
                    onChange={(e) =>
                      onUpdateElement(
                        activeTextEl.id,
                        {
                          bgPillColor: e.target.checked ? '#ffffff' : null,
                          bgPillOpacity: 0.85,
                        },
                        true,
                      )
                    }
                  />
                  Backdrop
                </label>
                {activeTextEl.bgPillColor && (
                  <input
                    type="color"
                    value={activeTextEl.bgPillColor}
                    onChange={(e) =>
                      onUpdateElement(activeTextEl.id, { bgPillColor: e.target.value }, false)
                    }
                    onBlur={() => onCommitScene(scene)}
                    className="h-6 w-6 cursor-pointer rounded border-0"
                  />
                )}
              </div>

              <div>
                <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                  <span>Rotation</span>
                  <span className="text-[#6c5f79]">{activeTextEl.rotation}°</span>
                </label>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={activeTextEl.rotation}
                  onChange={(e) =>
                    onUpdateElement(activeTextEl.id, { rotation: Number(e.target.value) }, false)
                  }
                  onPointerUp={() => onCommitScene(scene)}
                  className="mt-1 w-full accent-[#e11d48]"
                />
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#6c5f79]">
              Tap <strong>Add Text Box</strong> to insert text on your card.
            </p>
          )}
        </div>
      )}

      {/* STICKERS TAB */}
      {activeTab === 'stickers' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(['All', ...STICKER_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setStickerCat(cat)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                  stickerCat === cat
                    ? 'border-[#e11d48] bg-[#fff1f2] text-[#be123c]'
                    : 'border-[#f1dfe7] bg-white text-[#6c5f79]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-1 min-[380px]:grid-cols-4 sm:grid-cols-5">
            {filteredStickers.map((stk) => {
              const thumb = getStickerThumbUrl(stk.id, stk.defaultTint);
              return (
                <button
                  key={stk.id}
                  type="button"
                  onClick={() => onAddSticker(stk.id)}
                  title={`Add ${stk.label}`}
                  className="flex flex-col items-center gap-1 rounded-xl border border-[#f1dfe7] bg-[#fffbf7] p-2 transition hover:border-[#e11d48] hover:bg-[#fff1f2]"
                >
                  {thumb ? (
                    <img src={thumb} alt={stk.label} className="h-10 w-10 object-contain" />
                  ) : (
                    <Sticker className="h-7 w-7 text-[#e11d48]" />
                  )}
                  <span className="line-clamp-1 text-[9px] font-bold text-[#4a3f57]">
                    {stk.label}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedStickerEl && (
            <div className="space-y-2.5 rounded-2xl border border-[#f1dfe7] bg-[#fffbf7] p-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold text-[#4a3f57]">
                  Sticker Style: {selectedStickerEl.label}
                </p>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4a3f57]">
                  Color
                  <input
                    type="color"
                    value={selectedStickerEl.tint || '#e11d48'}
                    onChange={(e) =>
                      onUpdateElement(selectedStickerEl.id, { tint: e.target.value }, false)
                    }
                    onBlur={() => onCommitScene(scene)}
                    className="h-6 w-6 cursor-pointer rounded border-0"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Opacity</span>
                    <span className="text-[#6c5f79]">
                      {Math.round(selectedStickerEl.opacity * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(selectedStickerEl.opacity * 100)}
                    onChange={(e) =>
                      onUpdateElement(
                        selectedStickerEl.id,
                        { opacity: Number(e.target.value) / 100 },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Rotation</span>
                    <span className="text-[#6c5f79]">{selectedStickerEl.rotation}°</span>
                  </label>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={selectedStickerEl.rotation}
                    onChange={(e) =>
                      onUpdateElement(
                        selectedStickerEl.id,
                        { rotation: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
              </div>
            </div>
          )}
          <p className="text-[11px] text-[#6c5f79]">
            Tap any sticker to add it, then drag, resize, or rotate freely anywhere on the card.
          </p>
        </div>
      )}

      {/* PHOTO TAB */}
      {activeTab === 'photo' && (
        <div className="space-y-3">
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onAddPhoto(file);
              if (photoInputRef.current) photoInputRef.current.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#f9a8d4] bg-[#fff1f2] px-4 py-3 text-xs font-bold text-[#be123c] hover:bg-[#ffe4e6]"
          >
            <Upload className="h-4 w-4" />
            Upload Personal Photo (JPEG, PNG, WebP)
          </button>

          {activePhotoEl ? (
            <div className="space-y-3 rounded-2xl border border-[#f1dfe7] bg-[#fffbf7] p-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Crop Zoom</span>
                    <span className="text-[#6c5f79]">{activePhotoEl.cropZoom.toFixed(1)}×</span>
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.05}
                    value={activePhotoEl.cropZoom}
                    onChange={(e) =>
                      onUpdateElement(
                        activePhotoEl.id,
                        { cropZoom: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Corners</span>
                    <span className="text-[#6c5f79]">{activePhotoEl.borderRadius}px</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    value={activePhotoEl.borderRadius}
                    onChange={(e) =>
                      onUpdateElement(
                        activePhotoEl.id,
                        { borderRadius: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Crop Pan X</span>
                    <span className="text-[#6c5f79]">
                      {Math.round(activePhotoEl.cropOffsetX * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={activePhotoEl.cropOffsetX}
                    onChange={(e) =>
                      onUpdateElement(
                        activePhotoEl.id,
                        { cropOffsetX: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Crop Pan Y</span>
                    <span className="text-[#6c5f79]">
                      {Math.round(activePhotoEl.cropOffsetY * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={activePhotoEl.cropOffsetY}
                    onChange={(e) =>
                      onUpdateElement(
                        activePhotoEl.id,
                        { cropOffsetY: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Opacity</span>
                    <span className="text-[#6c5f79]">
                      {Math.round(activePhotoEl.opacity * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(activePhotoEl.opacity * 100)}
                    onChange={(e) =>
                      onUpdateElement(
                        activePhotoEl.id,
                        { opacity: Number(e.target.value) / 100 },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Rotation</span>
                    <span className="text-[#6c5f79]">{activePhotoEl.rotation}°</span>
                  </label>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={activePhotoEl.rotation}
                    onChange={(e) =>
                      onUpdateElement(
                        activePhotoEl.id,
                        { rotation: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="mt-1 w-full accent-[#e11d48]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#4a3f57]">
                  Frame
                  <input
                    type="range"
                    min={0}
                    max={16}
                    value={activePhotoEl.borderWidth}
                    onChange={(e) =>
                      onUpdateElement(
                        activePhotoEl.id,
                        { borderWidth: Number(e.target.value) },
                        false,
                      )
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="w-20 accent-[#e11d48]"
                  />
                </label>
                <input
                  type="color"
                  value={activePhotoEl.borderColor}
                  onChange={(e) =>
                    onUpdateElement(activePhotoEl.id, { borderColor: e.target.value }, false)
                  }
                  onBlur={() => onCommitScene(scene)}
                  className="h-6 w-6 cursor-pointer rounded border-0"
                />
                <button
                  type="button"
                  onClick={() =>
                    onUpdateElement(
                      activePhotoEl.id,
                      {
                        borderRadius: activePhotoEl.borderRadius >= 150 ? 20 : 200,
                      },
                      true,
                    )
                  }
                  className="rounded-lg border border-[#f1dfe7] bg-white px-2.5 py-1 text-[11px] font-bold text-[#4a3f57] hover:bg-[#fff1f2]"
                >
                  {activePhotoEl.borderRadius >= 150 ? 'Rounded Rect' : 'Circle / Pill'}
                </button>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4a3f57]">
                  <input
                    type="checkbox"
                    checked={Boolean(activePhotoEl.shadow)}
                    onChange={(e) =>
                      onUpdateElement(activePhotoEl.id, { shadow: e.target.checked }, true)
                    }
                  />
                  Shadow
                </label>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#6c5f79]">
              Upload a photo to resize, crop, zoom, rotate, and position it freely on the card.
            </p>
          )}
        </div>
      )}

      {/* BACKGROUND TAB */}
      {activeTab === 'background' && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#f1dfe7] bg-[#fffbf7] p-1">
            {(['solid', 'gradient', 'image'] as CardBackgroundType[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdateBackground({ type: mode }, true)}
                className={`rounded-lg py-1.5 text-xs font-bold capitalize ${
                  scene.background.type === mode
                    ? 'bg-white text-[#e11d48] shadow-sm'
                    : 'text-[#6c5f79]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {scene.background.type === 'solid' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                {CARD_COLORS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() =>
                      onUpdateBackground(
                        {
                          type: 'solid',
                          color: preset.bg,
                          frameColor: preset.accent,
                        },
                        true,
                      )
                    }
                    title={preset.name}
                    className={`h-8 w-8 rounded-full border-2 transition ${
                      scene.background.color === preset.bg
                        ? 'scale-110 border-[#1f1629]'
                        : 'border-[#f1dfe7]'
                    }`}
                    style={{ backgroundColor: preset.bg }}
                  />
                ))}
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#4a3f57]">
                Custom Color
                <input
                  type="color"
                  value={scene.background.color}
                  onChange={(e) =>
                    onUpdateBackground({ color: e.target.value, gradientFrom: e.target.value }, false)
                  }
                  onBlur={() => onCommitScene(scene)}
                  className="h-7 w-8 cursor-pointer rounded border-0"
                />
              </label>
            </div>
          )}

          {scene.background.type === 'gradient' && (
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-2">
                {CARD_GRADIENT_PRESETS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() =>
                      onUpdateBackground(
                        {
                          type: 'gradient',
                          color: g.from,
                          gradientFrom: g.from,
                          gradientVia: g.via ?? null,
                          gradientTo: g.to,
                          gradientDirection: g.direction,
                        },
                        true,
                      )
                    }
                    title={g.name}
                    className="h-10 rounded-xl border border-[#e2e8f0] shadow-sm transition hover:scale-105"
                    style={{
                      background:
                        g.direction === 'radial'
                          ? `radial-gradient(circle, ${g.from}, ${g.via ? `${g.via}, ` : ''}${g.to})`
                          : `linear-gradient(${
                              g.direction === 'horizontal'
                                ? '90deg'
                                : g.direction === 'vertical'
                                  ? '180deg'
                                  : '135deg'
                            }, ${g.from}, ${g.via ? `${g.via}, ` : ''}${g.to})`,
                    }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-[#4a3f57]">
                <label className="inline-flex items-center gap-1">
                  Start
                  <input
                    type="color"
                    value={scene.background.gradientFrom}
                    onChange={(e) =>
                      onUpdateBackground({ gradientFrom: e.target.value, color: e.target.value }, false)
                    }
                    onBlur={() => onCommitScene(scene)}
                    className="h-6 w-6 cursor-pointer rounded border-0"
                  />
                </label>
                <label className="inline-flex items-center gap-1">
                  End
                  <input
                    type="color"
                    value={scene.background.gradientTo}
                    onChange={(e) => onUpdateBackground({ gradientTo: e.target.value }, false)}
                    onBlur={() => onCommitScene(scene)}
                    className="h-6 w-6 cursor-pointer rounded border-0"
                  />
                </label>
                <select
                  value={scene.background.gradientDirection}
                  onChange={(e) =>
                    onUpdateBackground(
                      { gradientDirection: e.target.value as CardGradientDirection },
                      true,
                    )
                  }
                  className="rounded-lg border border-[#f1dfe7] bg-white px-2 py-1 text-[11px]"
                >
                  <option value="diagonal">Diagonal</option>
                  <option value="vertical">Vertical</option>
                  <option value="horizontal">Horizontal</option>
                  <option value="radial">Radial</option>
                </select>
              </div>
            </div>
          )}

          {scene.background.type === 'image' && (
            <div className="space-y-3">
              <input
                ref={bgInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onUploadBackgroundImage(file);
                  if (bgInputRef.current) bgInputRef.current.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => bgInputRef.current?.click()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#bae6fd] bg-[#f0f9ff] px-4 py-2.5 text-xs font-bold text-[#0369a1] hover:bg-[#e0f2fe]"
              >
                <ImagePlus className="h-4 w-4" />
                {scene.background.imageDataUrl
                  ? 'Replace Background Image'
                  : 'Upload Background Image'}
              </button>

              {scene.background.imageDataUrl && (
                <div className="space-y-2 rounded-xl border border-[#f1dfe7] bg-[#fffbf7] p-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#4a3f57]">
                    <select
                      value={scene.background.imageFit}
                      onChange={(e) =>
                        onUpdateBackground(
                          { imageFit: e.target.value as 'cover' | 'contain' },
                          true,
                        )
                      }
                      className="rounded-lg border border-[#f1dfe7] bg-white px-2 py-1"
                    >
                      <option value="cover">Cover full card</option>
                      <option value="contain">Fit inside card</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBackground({ type: 'solid', imageDataUrl: null }, true)
                      }
                      className="text-[#b42318] hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                  <label className="flex justify-between text-[11px] font-bold text-[#4a3f57]">
                    <span>Image Opacity</span>
                    <span>{Math.round((scene.background.imageOpacity ?? 1) * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round((scene.background.imageOpacity ?? 1) * 100)}
                    onChange={(e) =>
                      onUpdateBackground({ imageOpacity: Number(e.target.value) / 100 }, false)
                    }
                    onPointerUp={() => onCommitScene(scene)}
                    className="w-full accent-[#e11d48]"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 border-t border-[#f1dfe7] pt-3 text-[11px] font-bold text-[#4a3f57]">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={scene.background.showFrame}
                onChange={(e) => onUpdateBackground({ showFrame: e.target.checked }, true)}
              />
              Inner Frame
            </label>
            {scene.background.showFrame && (
              <input
                type="color"
                value={scene.background.frameColor}
                onChange={(e) => onUpdateBackground({ frameColor: e.target.value }, false)}
                onBlur={() => onCommitScene(scene)}
                className="h-5 w-5 cursor-pointer rounded border-0"
              />
            )}
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={scene.background.showTopRibbon}
                onChange={(e) => onUpdateBackground({ showTopRibbon: e.target.checked }, true)}
              />
              Top Rainbow Ribbon
            </label>
          </div>
        </div>
      )}

      {/* LAYERS TAB */}
      {activeTab === 'layers' && (
        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {[...scene.elements].reverse().map((el, revIdx) => {
            const isSelected = el.id === selectedId;
            return (
              <div
                key={el.id}
                onClick={() => onSelect(el.id)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                  isSelected
                    ? 'border-[#e11d48] bg-[#fff1f2] text-[#9d174d]'
                    : 'border-[#f1dfe7] bg-white text-[#4a3f57] hover:bg-[#fffbf7]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">
                    {el.type === 'text'
                      ? el.text.slice(0, 26) || 'Empty text'
                      : el.type === 'photo'
                        ? 'Uploaded Photo'
                        : el.label}
                  </p>
                  <p className="text-[10px] capitalize opacity-70">
                    {el.type} · Layer {scene.elements.length - revIdx} ·{' '}
                    {Math.round((el.opacity ?? 1) * 100)}%
                  </p>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(el.id, 'forward');
                    }}
                    title="Bring forward"
                    className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded p-1 hover:bg-white"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(el.id, 'backward');
                    }}
                    title="Send backward"
                    className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded p-1 hover:bg-white"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicateElement(el.id);
                    }}
                    title="Duplicate"
                    className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded p-1 hover:bg-white"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteElement(el.id);
                    }}
                    title="Delete"
                    className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded p-1 text-[#b42318] hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
