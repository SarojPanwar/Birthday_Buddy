import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { CardCanvasPreview } from './CardCanvasPreview';
import {
  canSharePreparedFile,
  downloadCardAsPdf,
  downloadCardAsPng,
  renderCardToPngFile,
  sharePreparedCardFile,
  type CardRenderData,
} from '../lib/cardExport';
import {
  buildWhatsAppClickToChatUrl,
  buildWhatsAppWebFallbackUrl,
  detectWhatsAppPlatform,
  triggerWhatsAppLink,
} from '../lib/whatsappShare';
import { WhatsAppShareFallback } from './WhatsAppShareFallback';

interface PublicCardPageProps {
  shareToken: string;
}

export function PublicCardPage({ shareToken }: PublicCardPageProps) {
  const [card, setCard] = useState<CardRenderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'png' | 'pdf' | null>(null);

  const [preparedCardFile, setPreparedCardFile] = useState<File | null>(null);
  const [prepareState, setPrepareState] = useState<'preparing' | 'ready' | 'error'>('preparing');
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [prepareRetryKey, setPrepareRetryKey] = useState(0);

  const [imageFallbackOpen, setImageFallbackOpen] = useState(false);
  const [imageFallbackReason, setImageFallbackReason] = useState<string | null>(null);
  const [showLinkFallback, setShowLinkFallback] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/cards/public/${encodeURIComponent(shareToken)}`)
      .then(async (res) => {
        const data = (await res.json()) as { card?: CardRenderData; error?: string };
        if (!active) return;
        if (!res.ok || !data.card) {
          setError(data.error || 'This birthday card link is unavailable.');
        } else {
          setCard(data.card);
        }
      })
      .catch(() => {
        if (active) setError('Unable to load this birthday card right now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareToken]);

  useEffect(() => {
    if (!card) return;
    let active = true;
    setPrepareState('preparing');
    setPrepareError(null);

    renderCardToPngFile(card, `happy-birthday-${card.recipientName || 'friend'}`)
      .then((file) => {
        if (!active) return;
        setPreparedCardFile(file);
        setPrepareState('ready');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setPreparedCardFile(null);
        setPrepareState('error');
        setPrepareError(
          err instanceof Error ? err.message : 'Unable to prepare the card PNG image.',
        );
      });

    return () => {
      active = false;
    };
  }, [card, prepareRetryKey]);

  const handleDownload = async (format: 'png' | 'pdf') => {
    if (!card) return;
    setDownloading(format);
    try {
      const name = `happy-birthday-${card.recipientName}`;
      if (format === 'png') await downloadCardAsPng(card, name);
      else await downloadCardAsPdf(card, name);
    } finally {
      setDownloading(null);
    }
  };

  const isDesktop = detectWhatsAppPlatform() === 'desktop';

  const handleOpenWhatsAppWeb = () => {
    if (!card) return;
    setShowLinkFallback(false);
    setShareNotice(null);
    const webUrl = buildWhatsAppWebFallbackUrl({ message: card.message });
    triggerWhatsAppLink(webUrl);
    setImageFallbackReason(
      'WhatsApp Web opened with your wish prefilled. Download the PNG card below to attach it in the chat (opening WhatsApp does not confirm delivery).',
    );
    setImageFallbackOpen(true);
  };

  const handleShareCardOnWhatsApp = () => {
    if (!card) return;
    setShowLinkFallback(false);
    setShareNotice(null);
    setImageFallbackReason(null);

    const textOnlyUrl = buildWhatsAppClickToChatUrl({ message: card.message });

    if (prepareState === 'preparing' || !preparedCardFile) {
      if (isDesktop) {
        triggerWhatsAppLink(textOnlyUrl);
        setImageFallbackReason(
          prepareState === 'error'
            ? prepareError || 'WhatsApp opened with your wish. Download the card PNG below to attach it.'
            : 'WhatsApp opened with your wish. Your PNG card will be ready to download in a moment.',
        );
        setImageFallbackOpen(true);
        return;
      }
      if (prepareState === 'error') {
        setImageFallbackReason(
          prepareError ||
            'Could not prepare the card PNG image. Download the card below and attach it in WhatsApp.',
        );
        setImageFallbackOpen(true);
      } else {
        setShareNotice('Preparing your birthday card image… Please tap Share on WhatsApp again in a moment.');
      }
      return;
    }

    if (!canSharePreparedFile(preparedCardFile)) {
      if (isDesktop) {
        triggerWhatsAppLink(textOnlyUrl);
        setImageFallbackReason(
          'WhatsApp Desktop opened with your wish (no website link). Download the PNG card below to attach it inside WhatsApp.',
        );
      } else {
        setImageFallbackReason(
          'Direct card image sharing is not supported in this browser. Download the PNG card below and attach it in WhatsApp with your wish.',
        );
      }
      setImageFallbackOpen(true);
      return;
    }

    sharePreparedCardFile(preparedCardFile, {
      title: card.title || `Happy Birthday, ${card.recipientName}!`,
      text: card.message,
    })
      .then((outcome) => {
        if (outcome === 'unsupported') {
          if (isDesktop) {
            triggerWhatsAppLink(textOnlyUrl);
            setImageFallbackReason(
              'WhatsApp Desktop opened with your wish (no website link). Download the PNG card below to attach it inside WhatsApp.',
            );
          } else {
            setImageFallbackReason(
              'Direct card image sharing is not supported in this browser. Download the PNG card below and attach it in WhatsApp with your wish.',
            );
          }
          setImageFallbackOpen(true);
        } else if (outcome === 'shared') {
          setImageFallbackOpen(false);
          setShareNotice('Share sheet opened with your birthday card image. Choose WhatsApp to send.');
        }
      })
      .catch(() => {
        setImageFallbackReason(
          'Could not open image sharing right now. Download the PNG card below and attach it in WhatsApp.',
        );
        setImageFallbackOpen(true);
      });
  };

  const handleCopyMessage = async () => {
    if (!card) return;
    try {
      await navigator.clipboard.writeText(card.message);
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 1800);
    } catch {
      // Ignore clipboard failure silently
    }
  };

  const currentUrl = typeof window !== 'undefined' ? window.location.href : null;
  const whatsappTextOnlyUrl = card
    ? buildWhatsAppClickToChatUrl({ message: card.message })
    : null;
  const whatsappLinkUrl = card
    ? buildWhatsAppClickToChatUrl({ message: card.message, cardUrl: currentUrl })
    : null;

  return (
    <div className="min-h-screen px-3.5 py-8 sm:px-4 sm:py-10">
      <div className="bday-ribbon fixed inset-x-0 top-0 h-1.5" />
      <div className="mx-auto max-w-lg text-center">
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#f1dfe7] bg-white px-4 py-1.5 text-xs font-bold text-[#e11d48] shadow-sm">
          <Sparkles className="h-3.5 w-3.5" />
          Birthday Buddy Card
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-[#f1dfe7] bg-white py-20 shadow-sm">
            <Loader2 className="h-7 w-7 animate-spin text-[#e11d48]" />
            <p className="mt-3 text-sm font-medium text-[#6c5f79]">Opening your birthday card…</p>
          </div>
        ) : error || !card ? (
          <div className="rounded-3xl border border-[#f1dfe7] bg-white p-8 shadow-sm">
            <h1 className="text-xl font-bold text-[#1f1629]">Card not found</h1>
            <p className="mt-2 text-sm text-[#6c5f79]">{error}</p>
            <a
              href="/"
              className="mt-5 inline-block rounded-xl bg-gradient-to-r from-[#e11d48] to-[#f97316] px-5 py-2.5 text-sm font-bold text-white"
            >
              Open Birthday Buddy
            </a>
          </div>
        ) : (
          <div className="space-y-4 animate-fade-in">
            <CardCanvasPreview card={card} />
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-2.5">
              <button
                type="button"
                onClick={handleShareCardOnWhatsApp}
                className="col-span-2 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#0d9488] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#0f766e] sm:col-span-1 sm:min-h-0"
              >
                {prepareState === 'preparing' && !isDesktop ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MessageCircle className="h-4 w-4" />
                )}
                Share on WhatsApp
              </button>
              {isDesktop && (
                <button
                  type="button"
                  onClick={handleOpenWhatsAppWeb}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#0d9488] bg-white px-4 py-2.5 text-sm font-bold text-[#0f766e] hover:bg-[#f0fdfa] sm:min-h-0"
                >
                  <ExternalLink className="h-4 w-4" />
                  WhatsApp Web
                </button>
              )}
              {whatsappLinkUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setImageFallbackOpen(false);
                    setShareNotice(null);
                    setShowLinkFallback(true);
                    triggerWhatsAppLink(whatsappLinkUrl);
                  }}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#0d9488] bg-white px-4 py-2.5 text-sm font-bold text-[#0f766e] hover:bg-[#f0fdfa] sm:min-h-0"
                >
                  <ExternalLink className="h-4 w-4" />
                  Share Card Link
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopyMessage()}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#f1dfe7] bg-[#fff1f2] px-4 py-2.5 text-sm font-bold text-[#be123c] hover:bg-[#ffe4e6] sm:min-h-0"
              >
                {copiedMsg ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedMsg ? 'Copied!' : 'Copy wish'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownload('png')}
                disabled={downloading !== null}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#e11d48] via-[#ec4899] to-[#f97316] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-60 sm:min-h-0"
              >
                <Download className="h-4 w-4" />
                {downloading === 'png' ? 'Exporting…' : 'Save as PNG'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownload('pdf')}
                disabled={downloading !== null}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#f1dfe7] bg-white px-4 py-2.5 text-sm font-bold text-[#1f1629] hover:bg-[#fff7ed] disabled:opacity-60 sm:min-h-0"
              >
                <FileText className="h-4 w-4 text-[#0284c7]" />
                {downloading === 'pdf' ? 'Exporting…' : 'Save as PDF'}
              </button>
            </div>

            {shareNotice && (
              <p className="rounded-xl border border-[#bae6fd] bg-[#f0f9ff] px-3 py-2 text-xs text-[#0369a1]">
                {shareNotice}
              </p>
            )}

            {prepareState === 'error' && !imageFallbackOpen && (
              <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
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

            {imageFallbackOpen && whatsappTextOnlyUrl && (
              <WhatsAppShareFallback
                clickToChatUrl={whatsappTextOnlyUrl}
                message={card.message}
                cardUrl={null}
                introMessage={
                  imageFallbackReason ||
                  'Direct card image sharing is not supported in this browser. Download the PNG card below and attach it in WhatsApp.'
                }
                openLabel="Open WhatsApp"
                onDownloadCard={() => void handleDownload('png')}
                downloadLabel="Download Card"
                onDismiss={() => {
                  setImageFallbackOpen(false);
                  setImageFallbackReason(null);
                }}
              />
            )}

            {showLinkFallback && whatsappLinkUrl && (
              <WhatsAppShareFallback
                clickToChatUrl={whatsappLinkUrl}
                message={card.message}
                cardUrl={currentUrl}
                onDismiss={() => setShowLinkFallback(false)}
              />
            )}

            <p className="text-xs text-[#6c5f79]">
              <a href="/" className="font-semibold text-[#e11d48] hover:underline">
                Create your own free birthday card with Birthday Buddy
              </a>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
