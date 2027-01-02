import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MessageCircle,
  Palette,
  Redo2,
  RotateCcw,
  Save,
  Share2,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  CARD_CATEGORIES,
  type BirthdayCardDTO,
  type BirthdayDTO,
  type CardCategory,
  type IntegrationStatus,
  type WishLanguage,
  type WishTone,
} from '../shared/types';
import { CARD_TEMPLATES, getTemplateById, type CardTemplate } from '../shared/cardTemplates';
import {
  buildSceneFromLegacyCard,
  CARD_CANVAS_HEIGHT,
  CARD_CANVAS_WIDTH,
  clamp,
  createElementId,
  extractSummaryFromScene,
  resolveCardScene,
  STICKER_CATALOG,
  STICKER_MAP,
  type CardBackground,
  type CardElement,
  type CardPhotoElement,
  type CardScene,
  type CardStickerElement,
  type CardTextElement,
} from '../shared/cardScene';
import {
  canSharePreparedFile,
  compressPhotoToDataUrl,
  downloadCardAsPdf,
  renderSceneToPngFile,
  sharePreparedCardFile,
  triggerBlobDownload,
} from '../lib/cardExport';
import { buildSocialShareUrls } from '../shared/geo';
import {
  buildWhatsAppClickToChatUrl,
  buildWhatsAppWebFallbackUrl,
  detectWhatsAppPlatform,
  triggerWhatsAppLink,
} from '../lib/whatsappShare';
import { CardCanvasPreview } from './CardCanvasPreview';
import { CardSceneEditorCanvas } from './CardSceneEditorCanvas';
import { CardElementInspector, type InspectorTab } from './CardElementInspector';
import { CardFinalPreviewModal } from './CardFinalPreviewModal';
import { WhatsAppShareFallback } from './WhatsAppShareFallback';

interface BirthdayCardsViewProps {
  birthdays: BirthdayDTO[];
  cards: BirthdayCardDTO[];
  integrations: IntegrationStatus;
  defaultSenderName: string;
  defaultTimezone: string;
  initialBirthdayId: number | null;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const MAX_HISTORY = 40;

function cloneScene(scene: CardScene): CardScene {
  return JSON.parse(JSON.stringify(scene)) as CardScene;
}

function makeInitialScene(defaultSenderName: string): CardScene {
  const tpl = CARD_TEMPLATES[0];
  return buildSceneFromLegacyCard({
    title: tpl.name,
    category: tpl.category,
    templateId: tpl.id,
    recipientName: '',
    senderName: defaultSenderName || '',
    message: tpl.defaultMessage,
    bgColor: tpl.bgColor,
    accentColor: tpl.accentColor,
    textColor: tpl.textColor,
    fontFamily: tpl.fontFamily,
    decorations: [...tpl.decorations],
    photoDataUrl: null,
  });
}

export function BirthdayCardsView({
  birthdays,
  cards,
  integrations,
  defaultSenderName,
  defaultTimezone: _defaultTimezone,
  initialBirthdayId,
  apiFetch,
  onRefresh,
  onNotify,
}: BirthdayCardsViewProps) {
  const [subTab, setSubTab] = useState<'gallery' | 'editor' | 'saved'>('gallery');
  const [selectedCategory, setSelectedCategory] = useState<'All' | CardCategory>('All');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('text');

  // Card metadata
  const [editingCardId, setEditingCardId] = useState<number | null>(null);
  const [selectedBirthdayId, setSelectedBirthdayId] = useState<string>(
    initialBirthdayId ? String(initialBirthdayId) : '',
  );
  const [templateId, setTemplateId] = useState<string>(CARD_TEMPLATES[0].id);
  const [category, setCategory] = useState<CardCategory>(CARD_TEMPLATES[0].category);
  const [title, setTitle] = useState<string>(CARD_TEMPLATES[0].name);
  const [recipientName, setRecipientName] = useState<string>('');
  const [senderName, setSenderName] = useState<string>(defaultSenderName || '');
  const [message, setMessage] = useState<string>(CARD_TEMPLATES[0].defaultMessage);
  const [accentColor, setAccentColor] = useState<string>(CARD_TEMPLATES[0].accentColor);
  const [textColor, setTextColor] = useState<string>(CARD_TEMPLATES[0].textColor);
  const [fontFamily, setFontFamily] = useState<string>(CARD_TEMPLATES[0].fontFamily);
  const [decorations, setDecorations] = useState<string[]>([...CARD_TEMPLATES[0].decorations]);
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  // Unified scene + Undo/Redo history stack
  const [scene, setScene] = useState<CardScene>(() => makeInitialScene(defaultSenderName));
  const [history, setHistory] = useState<CardScene[]>([]);
  const [future, setFuture] = useState<CardScene[]>([]);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const lastCommittedRef = useRef<string>(JSON.stringify(scene));

  // Final PNG preview modal
  const [previewOpen, setPreviewOpen] = useState(false);

  // AI wish helper inside editor
  const [aiTone, setAiTone] = useState<WishTone>('emotional');
  const [aiLang, setAiLang] = useState<WishLanguage>('English');
  const [aiLoading, setAiLoading] = useState(false);

  // Actions state
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);

  // WhatsApp delivery & pre-rendered card image state (always lossless 1200x1600 PNG)
  const [waPhone, setWaPhone] = useState('');
  const [waPreparedUrl, setWaPreparedUrl] = useState<string | null>(null);
  const [waShareCardUrl, setWaShareCardUrl] = useState<string | null>(null);
  const [preparedCardFile, setPreparedCardFile] = useState<File | null>(null);
  const [prepareState, setPrepareState] = useState<'preparing' | 'ready' | 'error'>('preparing');
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [prepareRetryKey, setPrepareRetryKey] = useState(0);
  const [imageFallbackOpen, setImageFallbackOpen] = useState(false);
  const [imageFallbackReason, setImageFallbackReason] = useState<string | null>(null);

  const [editorError, setEditorError] = useState<string | null>(null);

  const syncSummaryFromScene = useCallback((nextScene: CardScene) => {
    const recEl = nextScene.elements.find(
      (el): el is CardTextElement => el.type === 'text' && el.role === 'recipient',
    );
    const sndEl = nextScene.elements.find(
      (el): el is CardTextElement => el.type === 'text' && el.role === 'sender',
    );
    const msgEl = nextScene.elements.find(
      (el): el is CardTextElement => el.type === 'text' && el.role === 'message',
    );
    if (recEl) setRecipientName(recEl.text.replace(/!+$/, '').trim());
    if (sndEl) setSenderName(sndEl.text);
    if (msgEl) setMessage(msgEl.text);
  }, []);

  const commitScene = useCallback(
    (nextScene: CardScene) => {
      const nextJson = JSON.stringify(nextScene);
      if (nextJson === lastCommittedRef.current) return;
      try {
        const prevScene = JSON.parse(lastCommittedRef.current) as CardScene;
        setHistory((prev) => [...prev.slice(-(MAX_HISTORY - 1)), prevScene]);
        setFuture([]);
      } catch {
        // Ignore parse issue
      }
      lastCommittedRef.current = nextJson;
      setScene(nextScene);
      syncSummaryFromScene(nextScene);
    },
    [syncSummaryFromScene],
  );

  const resetHistoryTo = useCallback((nextScene: CardScene) => {
    const cloned = cloneScene(nextScene);
    lastCommittedRef.current = JSON.stringify(cloned);
    setScene(cloned);
    setHistory([]);
    setFuture([]);
    setSelectedElementId(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setFuture((f) => [cloneScene(scene), ...f.slice(0, MAX_HISTORY - 1)]);
    lastCommittedRef.current = JSON.stringify(previous);
    setScene(previous);
    syncSummaryFromScene(previous);
  }, [history, scene, syncSummaryFromScene]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((prev) => prev.slice(1));
    setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), cloneScene(scene)]);
    lastCommittedRef.current = JSON.stringify(next);
    setScene(next);
    syncSummaryFromScene(next);
  }, [future, scene, syncSummaryFromScene]);

  const updateTextRole = useCallback(
    (role: CardTextElement['role'], nextText: string, commit = false) => {
      const next: CardScene = {
        ...scene,
        elements: scene.elements.map((el) =>
          el.type === 'text' && el.role === role ? { ...el, text: nextText } : el,
        ),
      };
      if (commit) {
        commitScene(next);
      } else {
        setScene(next);
      }
    },
    [scene, commitScene],
  );

  useEffect(() => {
    if (initialBirthdayId) {
      setSelectedBirthdayId(String(initialBirthdayId));
      const b = birthdays.find((item) => item.id === initialBirthdayId);
      if (b) {
        setRecipientName(b.personName);
        if (b.whatsappNumber) setWaPhone(b.whatsappNumber);
        setScene((prev) => {
          const next: CardScene = {
            ...prev,
            elements: prev.elements.map((el) =>
              el.type === 'text' && el.role === 'recipient'
                ? { ...el, text: `${b.personName}!` }
                : el,
            ),
          };
          lastCommittedRef.current = JSON.stringify(next);
          return next;
        });
      }
      setSubTab('editor');
    }
  }, [initialBirthdayId, birthdays]);

  // Keyboard shortcuts for Undo / Redo / Delete / Nudge while editing
  useEffect(() => {
    if (subTab !== 'editor' || previewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!inInput) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')
      ) {
        if (!inInput) {
          e.preventDefault();
          handleRedo();
        }
        return;
      }

      if (inInput || !selectedElementId) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const next: CardScene = {
          ...scene,
          elements: scene.elements.filter((el) => el.id !== selectedElementId),
        };
        commitScene(next);
        setSelectedElementId(null);
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 2;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const next: CardScene = {
          ...scene,
          elements: scene.elements.map((el) =>
            el.id === selectedElementId
              ? {
                  ...el,
                  x: clamp(el.x + dx, -80, CARD_CANVAS_WIDTH + 80),
                  y: clamp(el.y + dy, -80, CARD_CANVAS_HEIGHT + 80),
                }
              : el,
          ),
        };
        commitScene(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subTab, previewOpen, selectedElementId, scene, handleUndo, handleRedo, commitScene]);

  const filteredTemplates = useMemo(
    () =>
      selectedCategory === 'All'
        ? CARD_TEMPLATES
        : CARD_TEMPLATES.filter((t) => t.category === selectedCategory),
    [selectedCategory],
  );

  const applyTemplate = (tpl: CardTemplate) => {
    const nextSender = senderName || defaultSenderName || '';
    const nextScene = buildSceneFromLegacyCard({
      title: tpl.name,
      category: tpl.category,
      templateId: tpl.id,
      recipientName,
      senderName: nextSender,
      message: tpl.defaultMessage,
      bgColor: tpl.bgColor,
      accentColor: tpl.accentColor,
      textColor: tpl.textColor,
      fontFamily: tpl.fontFamily,
      decorations: [...tpl.decorations],
      photoDataUrl: null,
    });
    setEditingCardId(null);
    setShareUrl(null);
    setWaPreparedUrl(null);
    setTemplateId(tpl.id);
    setCategory(tpl.category);
    setTitle(tpl.name);
    setAccentColor(tpl.accentColor);
    setTextColor(tpl.textColor);
    setFontFamily(tpl.fontFamily);
    setDecorations([...tpl.decorations]);
    setMessage(tpl.defaultMessage);
    setSenderName(nextSender);
    resetHistoryTo(nextScene);
    setEditorError(null);
    setSubTab('editor');
  };

  const handleResetTemplate = () => {
    const tpl = getTemplateById(templateId);
    const nextScene = buildSceneFromLegacyCard({
      title: tpl.name,
      category: tpl.category,
      templateId: tpl.id,
      recipientName,
      senderName: senderName || defaultSenderName || '',
      message: tpl.defaultMessage,
      bgColor: tpl.bgColor,
      accentColor: tpl.accentColor,
      textColor: tpl.textColor,
      fontFamily: tpl.fontFamily,
      decorations: [...tpl.decorations],
      photoDataUrl: null,
    });
    setCategory(tpl.category);
    setTitle(tpl.name);
    setAccentColor(tpl.accentColor);
    setTextColor(tpl.textColor);
    setFontFamily(tpl.fontFamily);
    setDecorations([...tpl.decorations]);
    setMessage(tpl.defaultMessage);
    commitScene(nextScene);
    setSelectedElementId(null);
    onNotify(`Reset to "${tpl.name}" template.`);
  };

  const loadSavedCard = (card: BirthdayCardDTO) => {
    const resolved = resolveCardScene({
      title: card.title,
      category: card.category,
      templateId: card.templateId,
      recipientName: card.recipientName,
      senderName: card.senderName,
      message: card.message,
      bgColor: card.bgColor,
      accentColor: card.accentColor,
      textColor: card.textColor,
      fontFamily: card.fontFamily,
      decorations: card.decorations,
      photoDataUrl: card.photoDataUrl,
      scene: card.scene ?? null,
    });

    setEditingCardId(card.id);
    setSelectedBirthdayId(card.birthdayId ? String(card.birthdayId) : '');
    setTemplateId(card.templateId);
    setCategory(card.category);
    setTitle(card.title);
    setRecipientName(card.recipientName);
    setSenderName(card.senderName);
    setMessage(card.message);
    setAccentColor(card.accentColor);
    setTextColor(card.textColor);
    setFontFamily(card.fontFamily);
    setDecorations(card.decorations);
    setShareUrl(card.shareUrl);
    setWaPreparedUrl(null);
    resetHistoryTo(resolved);

    const linked = birthdays.find((b) => b.id === card.birthdayId);
    if (linked?.whatsappNumber) {
      setWaPhone(linked.whatsappNumber);
    }
    setEditorError(null);
    setSubTab('editor');
  };

  // Element & Background mutators
  const handleUpdateElement = (id: string, patch: Partial<CardElement>, commit = false) => {
    const next: CardScene = {
      ...scene,
      elements: scene.elements.map((el) =>
        el.id === id ? ({ ...el, ...patch } as CardElement) : el,
      ),
    };
    if (commit) {
      commitScene(next);
    } else {
      setScene(next);
    }
  };

  const handleUpdateBackground = (patch: Partial<CardBackground>, commit = false) => {
    const next: CardScene = {
      ...scene,
      background: { ...scene.background, ...patch },
    };
    if (commit) {
      commitScene(next);
    } else {
      setScene(next);
    }
  };

  const handleAddText = () => {
    const newEl: CardTextElement = {
      id: createElementId('txt'),
      type: 'text',
      role: 'custom',
      text: 'Make a wish! ✨',
      x: 300,
      y: 340,
      width: 300,
      height: 58,
      rotation: 0,
      opacity: 1,
      fontFamily: fontFamily || '"Plus Jakarta Sans", sans-serif',
      fontSize: 28,
      fontWeight: 700,
      fontStyle: 'normal',
      textAlign: 'center',
      letterSpacing: 0,
      lineHeight: 1.2,
      color: textColor || '#1f1629',
    };
    const next: CardScene = { ...scene, elements: [...scene.elements, newEl] };
    commitScene(next);
    setSelectedElementId(newEl.id);
    setInspectorTab('text');
  };

  const handleAddSticker = (stickerId: string) => {
    const meta = STICKER_MAP[stickerId] ?? STICKER_CATALOG[0];
    // Slight stagger so adding several stickers never hides one exactly behind another
    const count = scene.elements.filter((el) => el.type === 'sticker').length;
    const offset = ((count % 5) - 2) * 28;
    const newEl: CardStickerElement = {
      id: createElementId('stk'),
      type: 'sticker',
      stickerId: meta.id,
      label: meta.label,
      tint: meta.defaultTint,
      x: clamp(300 + offset, 80, CARD_CANVAS_WIDTH - 80),
      y: clamp(280 + offset, 80, CARD_CANVAS_HEIGHT - 80),
      width: meta.defaultSize,
      height: meta.defaultSize,
      rotation: count % 2 === 0 ? -8 : 8,
      opacity: 1,
    };
    const next: CardScene = { ...scene, elements: [...scene.elements, newEl] };
    commitScene(next);
    setSelectedElementId(newEl.id);
  };

  const handleAddPhotoFile = async (file: File) => {
    setEditorError(null);
    try {
      const dataUrl = await compressPhotoToDataUrl(file);
      const newPhoto: CardPhotoElement = {
        id: createElementId('photo'),
        type: 'photo',
        src: dataUrl,
        x: 300,
        y: 355,
        width: 320,
        height: 220,
        rotation: 0,
        opacity: 1,
        borderRadius: 24,
        borderWidth: 5,
        borderColor: '#ffffff',
        cropZoom: 1,
        cropOffsetX: 0,
        cropOffsetY: 0,
        shadow: true,
      };
      const next: CardScene = { ...scene, elements: [...scene.elements, newPhoto] };
      commitScene(next);
      setSelectedElementId(newPhoto.id);
      setInspectorTab('photo');
      onNotify('Photo added! Drag, resize, crop, or rotate freely.');
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Unable to add photo.');
    }
  };

  const handleUploadBackgroundImage = async (file: File) => {
    setEditorError(null);
    try {
      const dataUrl = await compressPhotoToDataUrl(file);
      handleUpdateBackground(
        {
          type: 'image',
          imageDataUrl: dataUrl,
          imageFit: 'cover',
          imageOpacity: 1,
        },
        true,
      );
      onNotify('Background image applied.');
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Unable to set background image.');
    }
  };

  const handleDuplicateElement = (id: string) => {
    const target = scene.elements.find((el) => el.id === id);
    if (!target) return;
    const copy: CardElement = {
      ...(JSON.parse(JSON.stringify(target)) as CardElement),
      id: createElementId(target.type === 'text' ? 'txt' : target.type === 'photo' ? 'photo' : 'stk'),
      x: clamp(target.x + 26, 40, CARD_CANVAS_WIDTH - 40),
      y: clamp(target.y + 26, 40, CARD_CANVAS_HEIGHT - 40),
      ...(target.type === 'text' ? { role: 'custom' as const } : {}),
    };
    const next: CardScene = { ...scene, elements: [...scene.elements, copy] };
    commitScene(next);
    setSelectedElementId(copy.id);
  };

  const handleDeleteElement = (id: string) => {
    const next: CardScene = {
      ...scene,
      elements: scene.elements.filter((el) => el.id !== id),
    };
    commitScene(next);
    if (selectedElementId === id) setSelectedElementId(null);
  };

  const handleMoveLayer = (id: string, direction: 'forward' | 'backward' | 'front' | 'back') => {
    const idx = scene.elements.findIndex((el) => el.id === id);
    if (idx === -1) return;
    const copy = [...scene.elements];
    const [item] = copy.splice(idx, 1);
    let targetIdx = idx;
    if (direction === 'forward') targetIdx = Math.min(copy.length, idx + 1);
    else if (direction === 'backward') targetIdx = Math.max(0, idx - 1);
    else if (direction === 'front') targetIdx = copy.length;
    else if (direction === 'back') targetIdx = 0;
    copy.splice(targetIdx, 0, item);
    commitScene({ ...scene, elements: copy });
  };

  const handleGenerateAiWish = async () => {
    if (!integrations.aiAvailable) {
      setEditorError(
        'AI wish generator is not configured. Write a custom message or add GEMINI_API_KEY.',
      );
      return;
    }
    setAiLoading(true);
    setEditorError(null);
    try {
      const linked = birthdays.find((b) => String(b.id) === selectedBirthdayId);
      const res = await apiFetch('/api/ai/wishes', {
        method: 'POST',
        body: JSON.stringify({
          personName: recipientName.trim() || linked?.personName || 'Friend',
          relationship: linked?.relationship || category,
          tone: aiTone,
          language: aiLang,
          notes: linked?.notes || '',
          turningAge: linked?.turningAge ?? null,
        }),
      });
      const data = (await res.json()) as {
        wishes?: Array<{ message: string }>;
        error?: string;
      };
      if (!res.ok || !data.wishes?.[0]?.message) {
        setEditorError(data.error || 'Could not generate an AI wish right now.');
      } else {
        const aiText = data.wishes[0].message;
        setMessage(aiText);
        updateTextRole('message', aiText, true);
        onNotify('AI wish inserted into your card.');
      }
    } catch {
      setEditorError('Unable to reach the AI wish service right now.');
    } finally {
      setAiLoading(false);
    }
  };

  const persistCard = async (): Promise<BirthdayCardDTO | null> => {
    setEditorError(null);
    const summary = extractSummaryFromScene(scene, {
      recipientName: recipientName.trim() || 'Friend',
      senderName: senderName.trim(),
      message: message.trim() || 'Happy Birthday!',
      photoDataUrl: null,
    });
    if (!summary.recipientName.trim()) {
      setEditorError('Please enter the recipient’s name before saving.');
      return null;
    }
    if (!summary.message.trim()) {
      setEditorError('Please write a birthday message.');
      return null;
    }

    setSaving(true);
    try {
      const payload = {
        birthdayId: selectedBirthdayId ? Number(selectedBirthdayId) : null,
        title: title.trim() || `${category} Birthday Card`,
        category,
        templateId,
        recipientName: summary.recipientName,
        senderName: summary.senderName,
        message: summary.message,
        bgColor: /^#[0-9a-fA-F]{6}$/.test(summary.bgColor) ? summary.bgColor : '#fff1f2',
        accentColor: /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#e11d48',
        textColor: /^#[0-9a-fA-F]{6}$/.test(textColor) ? textColor : '#1f1629',
        fontFamily,
        decorations,
        photoDataUrl: summary.photoDataUrl,
        scene,
      };
      const path = editingCardId ? `/api/cards/${editingCardId}` : '/api/cards';
      const method = editingCardId ? 'PUT' : 'POST';
      const res = await apiFetch(path, { method, body: JSON.stringify(payload) });
      const data = (await res.json()) as { card?: BirthdayCardDTO; error?: string };
      if (!res.ok || !data.card) {
        setEditorError(data.error || 'Could not save card.');
        return null;
      }
      setEditingCardId(data.card.id);
      setShareUrl(data.card.shareUrl);
      await onRefresh();
      onNotify(editingCardId ? 'Card updated.' : 'Card saved! Shareable link ready.');
      return data.card;
    } catch {
      setEditorError('Unable to save birthday card.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCard = async (cardId: number) => {
    try {
      const res = await apiFetch(`/api/cards/${cardId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setEditorError(data.error || 'Unable to delete card.');
        return;
      }
      if (editingCardId === cardId) {
        setEditingCardId(null);
        setShareUrl(null);
      }
      await onRefresh();
      onNotify('Card deleted.');
    } catch {
      setEditorError('Unable to delete card.');
    }
  };

  const cardRenderData = useMemo(
    () => ({
      title,
      category,
      templateId,
      recipientName: recipientName || 'Friend',
      senderName: senderName || 'Your friend',
      message,
      bgColor: scene.background.color || '#fff1f2',
      accentColor,
      textColor,
      fontFamily,
      decorations,
      photoDataUrl:
        scene.elements.find((el): el is CardPhotoElement => el.type === 'photo')?.src ?? null,
      scene,
    }),
    [title, category, templateId, recipientName, senderName, message, accentColor, textColor, fontFamily, decorations, scene],
  );

  // Pre-render the EXACT high-resolution 1200x1600 lossless PNG whenever the scene changes.
  // Reused identically by Final PNG Preview, Download Card, and Share on WhatsApp!
  useEffect(() => {
    if (subTab !== 'editor') return;
    let active = true;
    setPrepareState('preparing');
    setPrepareError(null);

    const timer = window.setTimeout(() => {
      const fileName = `birthday-card-${recipientName || 'friend'}`;
      renderSceneToPngFile(scene, fileName)
        .then((file) => {
          if (!active) return;
          setPreparedCardFile(file);
          setPrepareState('ready');
          setPrepareError(null);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setPreparedCardFile(null);
          setPrepareState('error');
          setPrepareError(
            err instanceof Error
              ? err.message
              : 'Could not prepare the birthday card PNG image.',
          );
        });
    }, 280);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [subTab, scene, recipientName, prepareRetryKey]);

  const handleDownloadPreparedPng = async () => {
    setExporting('png');
    setEditorError(null);
    try {
      if (preparedCardFile && prepareState === 'ready') {
        triggerBlobDownload(preparedCardFile, preparedCardFile.name);
        onNotify('Card downloaded as lossless PNG (1200×1600).');
      } else {
        const fresh = await renderSceneToPngFile(
          scene,
          `birthday-card-${recipientName || 'friend'}`,
        );
        setPreparedCardFile(fresh);
        setPrepareState('ready');
        triggerBlobDownload(fresh, fresh.name);
        onNotify('Card downloaded as lossless PNG (1200×1600).');
      }
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Unable to export card.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    setEditorError(null);
    try {
      await downloadCardAsPdf(cardRenderData, `birthday-card-${recipientName || 'friend'}`);
      onNotify('Card downloaded as PDF.');
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Unable to export PDF.');
    } finally {
      setExporting(null);
    }
  };

  const handlePrepareWhatsAppLink = async () => {
    setEditorError(null);
    const saved = editingCardId
      ? cards.find((c) => c.id === editingCardId) ?? (await persistCard())
      : await persistCard();
    if (!saved) return;

    try {
      const res = await apiFetch(`/api/cards/${saved.id}/whatsapp-link`, {
        method: 'POST',
        body: JSON.stringify({
          phone: waPhone.trim() || null,
          messageOverride: message.trim(),
        }),
      });
      const data = (await res.json()) as {
        whatsappUrl?: string;
        shareUrl?: string | null;
        error?: string;
      };
      if (!res.ok || !data.whatsappUrl) {
        setEditorError(data.error || 'Could not generate WhatsApp share link.');
        return;
      }
      setWaPreparedUrl(data.whatsappUrl);
      setWaShareCardUrl(data.shareUrl ?? saved.shareUrl ?? null);
      triggerWhatsAppLink(data.whatsappUrl);
      onNotify('Opening WhatsApp. Press Send inside WhatsApp to deliver.');
      await onRefresh();
    } catch {
      setEditorError('Unable to prepare WhatsApp link.');
    }
  };

  const isDesktop = detectWhatsAppPlatform() === 'desktop';

  const handleOpenWhatsAppWeb = () => {
    setEditorError(null);
    const wishText = message.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`;
    const webUrl = buildWhatsAppWebFallbackUrl({
      phone: waPhone.trim() || null,
      message: wishText,
    });
    triggerWhatsAppLink(webUrl);
    setWaPreparedUrl(null);
    setImageFallbackReason(
      'WhatsApp Web opened with your wish prefilled. Download the PNG card below to attach it in the chat (opening WhatsApp does not confirm delivery).',
    );
    setImageFallbackOpen(true);
    onNotify('Opening WhatsApp Web. Download the PNG card to attach it.');
  };

  // Preserved working WhatsApp image sharing (synchronous Web Share API on mobile + Desktop WhatsApp fallback)
  const handleShareCardOnWhatsApp = () => {
    setEditorError(null);
    setWaPreparedUrl(null);
    setImageFallbackReason(null);

    const shareTitle = title.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`;
    const wishText = message.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`;
    const desktopWaUrl = buildWhatsAppClickToChatUrl({
      phone: waPhone.trim() || null,
      message: wishText,
    });

    if (prepareState === 'preparing' || !preparedCardFile) {
      if (isDesktop) {
        triggerWhatsAppLink(desktopWaUrl);
        setImageFallbackReason(
          prepareState === 'error'
            ? prepareError ||
              'WhatsApp opened with your wish. Download the card PNG below to attach it.'
            : 'WhatsApp opened with your wish. Your PNG card will be ready to download in a moment.',
        );
        setImageFallbackOpen(true);
        onNotify('Opening WhatsApp. Press Send inside WhatsApp to deliver.');
        return;
      }
      if (prepareState === 'error') {
        setImageFallbackReason(
          prepareError ||
            'Could not prepare the card PNG image. Retry or download the card below to share it in WhatsApp.',
        );
        setImageFallbackOpen(true);
      } else {
        onNotify('Preparing your card image… Please tap Share on WhatsApp again in a moment.');
      }
      return;
    }

    if (!canSharePreparedFile(preparedCardFile)) {
      if (isDesktop) {
        triggerWhatsAppLink(desktopWaUrl);
        setImageFallbackReason(
          'WhatsApp Desktop opened with your wish and recipient number (no website link). Download the PNG card below to attach it inside WhatsApp.',
        );
        onNotify('Opening WhatsApp. Press Send inside WhatsApp to deliver.');
      } else {
        setImageFallbackReason(
          'Direct card image sharing is not supported in this browser. Download the PNG card below and attach it in WhatsApp with your wish.',
        );
      }
      setImageFallbackOpen(true);
      return;
    }

    sharePreparedCardFile(preparedCardFile, {
      title: shareTitle,
      text: wishText,
    })
      .then((result) => {
        if (result === 'unsupported') {
          if (isDesktop) {
            triggerWhatsAppLink(desktopWaUrl);
            setImageFallbackReason(
              'WhatsApp Desktop opened with your wish (no website link). Download the PNG card below to attach it inside WhatsApp.',
            );
          } else {
            setImageFallbackReason(
              'Direct card image sharing is not supported in this browser. Download the PNG card below and attach it in WhatsApp with your wish.',
            );
          }
          setImageFallbackOpen(true);
        } else if (result === 'shared') {
          setImageFallbackOpen(false);
          onNotify('Share sheet opened with your birthday card image. Choose WhatsApp to send.');
        }
      })
      .catch(() => {
        setImageFallbackReason(
          'Could not open the share menu for this card image. Download the PNG card below and attach it in WhatsApp.',
        );
        setImageFallbackOpen(true);
      });
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      onNotify('Shareable card link copied!');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setEditorError('Could not copy link automatically.');
    }
  };

  const handleCopyMessage = async () => {
    const clean = message.trim();
    if (!clean) {
      setEditorError('Write a birthday message first to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedMessage(true);
      onNotify('Birthday message copied!');
      window.setTimeout(() => setCopiedMessage(false), 1800);
    } catch {
      setEditorError('Could not copy message automatically.');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.share) return;
    setEditorError(null);
    try {
      await navigator.share({
        title: title.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`,
        text: message.trim(),
        url: shareUrl ?? undefined,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const socialLinks = buildSocialShareUrls({
    phone: waPhone.trim() || null,
    message: message.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`,
    cardUrl: shareUrl,
  });

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header & sub-navigation */}
      <section className="rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#ec4899]">
              Digital Studio
            </p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#1f1629] sm:text-2xl">
              Birthday Cards
            </h2>
            <p className="mt-1 text-sm text-[#6c5f79]">
              Design freely with multiple text boxes, vibrant gradients, cropped photos, and
              draggable stickers. Preview and export crisp 1200×1600 PNGs.
            </p>
          </div>

          <div className="grid w-full grid-cols-3 rounded-xl border border-[#f1dfe7] bg-[#fffbf7] p-1 sm:flex sm:w-auto">
            {(
              [
                { id: 'gallery', label: 'Templates' },
                { id: 'editor', label: 'Card Editor' },
                { id: 'saved', label: `Saved (${cards.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[38px] whitespace-nowrap rounded-lg px-2 py-2 text-[11px] font-bold transition sm:min-h-0 sm:px-3.5 sm:text-xs ${
                  subTab === t.id
                    ? 'bg-gradient-to-r from-[#e11d48] to-[#f97316] text-white shadow-sm'
                    : 'text-[#6c5f79] hover:text-[#1f1629]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Gallery View */}
      {subTab === 'gallery' && (
        <section className="space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible sm:pb-0">
            {(['All', ...CARD_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-bold transition sm:min-h-0 ${
                  selectedCategory === cat
                    ? 'border-[#e11d48] bg-[#fff1f2] text-[#be123c]'
                    : 'border-[#f1dfe7] bg-white text-[#4a3f57] hover:bg-[#fff7ed]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTemplates.map((tpl) => (
              <article
                key={tpl.id}
                className="flex flex-col justify-between rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <CardCanvasPreview
                  compact
                  card={{
                    title: tpl.name,
                    category: tpl.category,
                    templateId: tpl.id,
                    recipientName: recipientName || 'Alex',
                    senderName: defaultSenderName || 'You',
                    message: tpl.defaultMessage,
                    bgColor: tpl.bgColor,
                    accentColor: tpl.accentColor,
                    textColor: tpl.textColor,
                    fontFamily: tpl.fontFamily,
                    decorations: tpl.decorations,
                    photoDataUrl: null,
                  }}
                />
                <div className="mt-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#1f1629]">{tpl.name}</p>
                    <p className="text-xs text-[#6c5f79]">{tpl.category}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="rounded-xl bg-gradient-to-r from-[#e11d48] to-[#f97316] px-3.5 py-2 text-xs font-bold text-white hover:brightness-105"
                  >
                    Customize
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Saved Cards View */}
      {subTab === 'saved' && (
        <section className="space-y-4">
          {cards.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#f1dfe7] bg-white p-10 text-center">
              <Palette className="mx-auto h-8 w-8 text-[#ec4899]" />
              <p className="mt-3 text-sm font-bold text-[#1f1629]">No saved birthday cards yet</p>
              <p className="mt-1 text-xs text-[#6c5f79]">
                Pick a template to create and save your first personalized card.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('gallery')}
                className="mt-4 rounded-xl bg-gradient-to-r from-[#e11d48] to-[#f97316] px-4 py-2 text-xs font-bold text-white"
              >
                Browse templates
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map((c) => (
                <article
                  key={c.id}
                  className="flex flex-col rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm"
                >
                  <CardCanvasPreview compact card={c} />
                  <div className="mt-3 flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#1f1629]">{c.title}</p>
                      <p className="text-xs text-[#6c5f79]">
                        For {c.recipientName} · {c.category}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => loadSavedCard(c)}
                      className="rounded-lg bg-[#fff1f2] px-3 py-1.5 text-xs font-bold text-[#be123c] hover:bg-[#ffe4e6]"
                    >
                      Edit & Send
                    </button>
                    <a
                      href={c.shareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#f1dfe7] px-3 py-1.5 text-xs font-semibold text-[#0284c7] hover:bg-[#f0f9ff]"
                    >
                      Open link
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCard(c.id)}
                      className="ml-auto rounded-lg p-1.5 text-[#b42318] hover:bg-red-50"
                      aria-label={`Delete ${c.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Creative WYSIWYG Card Editor View */}
      {subTab === 'editor' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Right on desktop / Top on mobile: Interactive Live Canvas */}
          <section className="order-1 flex flex-col items-center justify-start gap-3 rounded-3xl border border-[#f1dfe7] bg-white p-3.5 shadow-sm sm:p-6 xl:order-2 xl:col-span-6 xl:sticky xl:top-6 xl:self-start">
            <div className="flex w-full max-w-[440px] flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={history.length === 0}
                  title="Undo (Ctrl+Z)"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#f1dfe7] bg-[#fffbf7] px-2 py-1.5 text-xs font-bold text-[#4a3f57] hover:bg-[#fff1f2] disabled:opacity-40 sm:min-h-0 sm:px-2.5"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={future.length === 0}
                  title="Redo (Ctrl+Shift+Z)"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#f1dfe7] bg-[#fffbf7] px-2 py-1.5 text-xs font-bold text-[#4a3f57] hover:bg-[#fff1f2] disabled:opacity-40 sm:min-h-0 sm:px-2.5"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                  Redo
                </button>
                <button
                  type="button"
                  onClick={handleResetTemplate}
                  title="Reset template layout"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#f1dfe7] bg-white px-2 py-1.5 text-xs font-bold text-[#6c5f79] hover:text-[#1f1629] sm:min-h-0 sm:px-2.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              </div>

              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#1f1629] px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#312244] sm:min-h-0"
              >
                <Eye className="h-3.5 w-3.5" />
                Final Preview
              </button>
            </div>

            <CardSceneEditorCanvas
              scene={scene}
              selectedId={selectedElementId}
              onSelect={(id) => {
                setSelectedElementId(id);
                const el = scene.elements.find((item) => item.id === id);
                if (el?.type === 'text') setInspectorTab('text');
                else if (el?.type === 'photo') setInspectorTab('photo');
                else if (el?.type === 'sticker') setInspectorTab('stickers');
              }}
              onChangeScene={setScene}
              onCommitScene={commitScene}
              onDoubleClickText={(id) => {
                setSelectedElementId(id);
                setInspectorTab('text');
              }}
            />

            <p className="text-center text-[11px] text-[#6c5f79]">
              Exact 3:4 canvas · Exports lossless 1200×1600 sRGB PNG (handles are never exported)
            </p>
          </section>

          {/* Left on desktop / Bottom on mobile: Customization Inspector & Sharing */}
          <section className="order-2 space-y-4 rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm sm:p-5 xl:order-1 xl:col-span-6">
            {/* Quick link & names */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-[#4a3f57]">Link to birthday</label>
                <select
                  value={selectedBirthdayId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedBirthdayId(val);
                    const b = birthdays.find((item) => String(item.id) === val);
                    if (b) {
                      setRecipientName(b.personName);
                      updateTextRole('recipient', `${b.personName}!`, true);
                      if (b.whatsappNumber) setWaPhone(b.whatsappNumber);
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-[#f1dfe7] bg-[#fffbf7] px-3 py-2 text-sm text-[#1f1629]"
                >
                  <option value="">None (standalone card)</option>
                  {birthdays.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.personName} ({b.formattedDate})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4a3f57]">Category</label>
                <select
                  value={category}
                  onChange={(e) => {
                    const val = e.target.value as CardCategory;
                    setCategory(val);
                    updateTextRole('category', val.toUpperCase(), true);
                  }}
                  className="mt-1 w-full rounded-xl border border-[#f1dfe7] bg-[#fffbf7] px-3 py-2 text-sm text-[#1f1629]"
                >
                  {CARD_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-bold text-[#4a3f57]">Card title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4a3f57]">Recipient name</label>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRecipientName(val);
                    updateTextRole('recipient', val ? `${val}!` : 'Friend!', false);
                  }}
                  onBlur={() => commitScene(scene)}
                  placeholder="Anjali"
                  className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4a3f57]">From (sender)</label>
                <input
                  type="text"
                  value={senderName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSenderName(val);
                    updateTextRole('sender', val || 'Your friend', false);
                  }}
                  onBlur={() => commitScene(scene)}
                  placeholder="Your name"
                  className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629]"
                />
              </div>
            </div>

            {/* Creative Studio Inspector */}
            <CardElementInspector
              scene={scene}
              selectedId={selectedElementId}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              onSelect={setSelectedElementId}
              onUpdateElement={handleUpdateElement}
              onCommitScene={commitScene}
              onUpdateBackground={handleUpdateBackground}
              onAddText={handleAddText}
              onAddSticker={handleAddSticker}
              onAddPhoto={handleAddPhotoFile}
              onUploadBackgroundImage={handleUploadBackgroundImage}
              onDuplicateElement={handleDuplicateElement}
              onDeleteElement={handleDeleteElement}
              onMoveLayer={handleMoveLayer}
              aiTone={aiTone}
              aiLang={aiLang}
              aiLoading={aiLoading}
              onChangeAiTone={setAiTone}
              onChangeAiLang={setAiLang}
              onGenerateAiWish={handleGenerateAiWish}
            />

            {editorError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-[#b42318]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{editorError}</span>
              </div>
            )}

            {/* Save, Preview, Copy & Download buttons */}
            <div className="grid grid-cols-2 gap-2 border-t border-[#f1dfe7] pt-4 sm:flex sm:flex-wrap">
              <button
                type="button"
                onClick={() => void persistCard()}
                disabled={saving}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#e11d48] via-[#ec4899] to-[#f97316] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-60 sm:min-h-0"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {editingCardId ? 'Update card' : 'Save card'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#1f1629] px-3.5 py-2.5 text-xs font-bold text-white hover:bg-[#312244] sm:min-h-0"
              >
                <Eye className="h-3.5 w-3.5" />
                Preview PNG
              </button>
              <button
                type="button"
                onClick={() => void handleCopyMessage()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#f1dfe7] bg-[#fff1f2] px-3.5 py-2.5 text-xs font-bold text-[#be123c] hover:bg-[#ffe4e6] sm:min-h-0"
              >
                {copiedMessage ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedMessage ? 'Message copied' : 'Copy message'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPreparedPng()}
                disabled={exporting !== null}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#f1dfe7] bg-white px-3.5 py-2.5 text-xs font-bold text-[#1f1629] hover:bg-[#fff7ed] sm:min-h-0"
              >
                <Download className="h-3.5 w-3.5 text-[#0d9488]" />
                {exporting === 'png' ? 'Exporting…' : 'Download PNG'}
              </button>
              <button
                type="button"
                onClick={() => void handleExportPdf()}
                disabled={exporting !== null}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#f1dfe7] bg-white px-3.5 py-2.5 text-xs font-bold text-[#1f1629] hover:bg-[#f0f9ff] sm:min-h-0"
              >
                <FileText className="h-3.5 w-3.5 text-[#0284c7]" />
                {exporting === 'pdf' ? 'Exporting…' : 'Download PDF'}
              </button>
              {shareUrl && (
                <button
                  type="button"
                  onClick={() => void handleCopyShareUrl()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#f1dfe7] bg-[#f0f9ff] px-3.5 py-2.5 text-xs font-bold text-[#0369a1] sm:min-h-0"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedLink ? 'Copied link' : 'Copy share link'}
                </button>
              )}
            </div>

            {/* Primary WhatsApp Sharing Section (Preserved Intact) */}
            <div className="space-y-3 rounded-2xl border border-[#99f6e4] bg-[#f0fdfa] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#134e4a]">
                  <MessageCircle className="h-4 w-4 shrink-0 text-[#0d9488]" />
                  Share on WhatsApp (Primary)
                </h3>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0f766e]">
                  {prepareState === 'preparing'
                    ? 'Preparing PNG…'
                    : prepareState === 'error'
                      ? 'PNG export issue'
                      : 'PNG image + wish'}
                </span>
              </div>

              <input
                type="tel"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                placeholder="+91 98765 43210 (optional for Share Card Link)"
                className="min-h-[40px] w-full rounded-xl border border-[#99f6e4] bg-white px-3 py-2 text-xs text-[#1f1629] sm:min-h-0"
              />

              <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={handleShareCardOnWhatsApp}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#0d9488] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0f766e] sm:min-h-0"
                >
                  {prepareState === 'preparing' && !isDesktop ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className="h-3.5 w-3.5" />
                  )}
                  Share on WhatsApp
                </button>
                {isDesktop && (
                  <button
                    type="button"
                    onClick={handleOpenWhatsAppWeb}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#0d9488] bg-white px-3.5 py-2 text-xs font-bold text-[#0f766e] hover:bg-[#ccfbf1] sm:min-h-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    WhatsApp Web
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handlePrepareWhatsAppLink()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#0d9488] bg-white px-3.5 py-2 text-xs font-bold text-[#0f766e] hover:bg-[#ccfbf1] sm:min-h-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Share Card Link
                </button>
              </div>

              {prepareState === 'error' && !imageFallbackOpen && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <span>{prepareError || 'Could not prepare the card PNG image right now.'}</span>
                  <button
                    type="button"
                    onClick={() => setPrepareRetryKey((k) => k + 1)}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 font-bold text-white hover:bg-amber-700"
                  >
                    Retry
                  </button>
                </div>
              )}

              {imageFallbackOpen ? (
                <WhatsAppShareFallback
                  clickToChatUrl={buildWhatsAppClickToChatUrl({
                    phone: waPhone.trim() || null,
                    message: message.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`,
                  })}
                  phone={waPhone.trim() || null}
                  message={message.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`}
                  cardUrl={null}
                  introMessage={
                    imageFallbackReason ||
                    'Direct card image sharing is not supported in this browser. Download the PNG card below and attach it in WhatsApp.'
                  }
                  openLabel="Open WhatsApp"
                  onDownloadCard={() => void handleDownloadPreparedPng()}
                  downloadLabel="Download Card"
                  onCopySuccess={() => onNotify('Birthday message copied!')}
                  onDismiss={() => {
                    setImageFallbackOpen(false);
                    setImageFallbackReason(null);
                  }}
                />
              ) : waPreparedUrl ? (
                <WhatsAppShareFallback
                  clickToChatUrl={waPreparedUrl}
                  phone={waPhone.trim() || null}
                  message={message.trim() || `Happy Birthday, ${recipientName || 'Friend'}!`}
                  cardUrl={waShareCardUrl ?? shareUrl}
                  onCopySuccess={() => onNotify('Birthday message copied!')}
                  onDismiss={() => setWaPreparedUrl(null)}
                />
              ) : (
                <p className="text-[11px] text-[#0f766e]">
                  On mobile, shares the lossless PNG birthday card directly with your wish (no
                  website link). On desktop, opens WhatsApp Desktop or WhatsApp Web—download the
                  card to attach, or use <strong>Share Card Link</strong>. External apps may apply
                  their own image compression.
                </p>
              )}
            </div>

            {/* Social Media Sharing Section */}
            <div className="space-y-3 rounded-2xl border border-[#f1dfe7] bg-[#fffbf7] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#1f1629]">
                  <Share2 className="h-4 w-4 text-[#ec4899]" />
                  Share on Social Media
                </h3>
                {!shareUrl && (
                  <span className="text-[11px] font-medium text-[#6c5f79]">
                    Save card to attach link
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <a
                  href={socialLinks.telegram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#bae6fd] bg-white px-3 py-2 text-xs font-bold text-[#0369a1] hover:bg-[#f0f9ff] sm:min-h-0"
                >
                  Telegram
                  <ExternalLink className="h-3 w-3" />
                </a>
                {socialLinks.facebook && (
                  <a
                    href={socialLinks.facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#bfdbfe] bg-white px-3 py-2 text-xs font-bold text-[#1d4ed8] hover:bg-[#eff6ff] sm:min-h-0"
                  >
                    Facebook
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <a
                  href={socialLinks.x}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-bold text-[#1f1629] hover:bg-slate-50 sm:min-h-0"
                >
                  X / Twitter
                  <ExternalLink className="h-3 w-3" />
                </a>
                {socialLinks.linkedin && (
                  <a
                    href={socialLinks.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#cbd5e1] bg-white px-3 py-2 text-xs font-bold text-[#0f172a] hover:bg-slate-50 sm:min-h-0"
                  >
                    LinkedIn
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <a
                  href={socialLinks.sms}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#f1dfe7] bg-white px-3 py-2 text-xs font-bold text-[#4a3f57] hover:bg-[#fff1f2] sm:min-h-0"
                >
                  SMS / Text
                </a>
                {canNativeShare && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#ec4899] to-[#f97316] px-3 py-2 text-xs font-bold text-white hover:brightness-105 sm:min-h-0"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    More apps
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#6c5f79]">
                For Instagram, Snapchat, or other apps, download the PNG card and tap{' '}
                <strong>Copy message</strong> to post or send directly.
              </p>
            </div>
          </section>
        </div>
      )}

      {/* True Generated-PNG Final Preview Modal */}
      <CardFinalPreviewModal
        open={previewOpen}
        pngFile={preparedCardFile}
        preparing={prepareState === 'preparing'}
        error={prepareState === 'error' ? prepareError : null}
        onContinueEditing={() => setPreviewOpen(false)}
        onDownloadCard={() => void handleDownloadPreparedPng()}
        onShareCard={handleShareCardOnWhatsApp}
        onRetry={() => setPrepareRetryKey((k) => k + 1)}
      />
    </div>
  );
}
