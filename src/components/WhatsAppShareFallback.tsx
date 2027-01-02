import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, RefreshCw, X } from 'lucide-react';
import {
  formatWhatsAppCopyText,
  getWhatsAppFallbackOption,
  triggerWhatsAppLink,
} from '../lib/whatsappShare';

interface WhatsAppShareFallbackProps {
  clickToChatUrl: string;
  phone?: string | null;
  message: string;
  cardUrl?: string | null;
  introMessage?: string;
  openLabel?: string;
  onDownloadCard?: () => void;
  downloadLabel?: string;
  onCopySuccess?: () => void;
  onDismiss: () => void;
}

/**
 * Inline, user-controlled fallback shown for WhatsApp sharing.
 * Never auto-redirects to an app store and never claims delivery was confirmed.
 */
export function WhatsAppShareFallback({
  clickToChatUrl,
  phone,
  message,
  cardUrl,
  introMessage,
  openLabel,
  onDownloadCard,
  downloadLabel = 'Download Card',
  onCopySuccess,
  onDismiss,
}: WhatsAppShareFallbackProps) {
  const [copied, setCopied] = useState(false);

  const fallback = getWhatsAppFallbackOption(undefined, {
    phone,
    message,
    cardUrl,
  });

  const handleCopy = async () => {
    const text = formatWhatsAppCopyText(message, cardUrl);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onCopySuccess?.();
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked; leave button interactive
    }
  };

  return (
    <div
      role="status"
      className="space-y-2.5 rounded-xl border border-[#99f6e4] bg-white p-3 text-left text-xs text-[#134e4a]"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="leading-relaxed">
          {introMessage ? (
            <>
              <span>{introMessage}</span> {fallback.helperText}
            </>
          ) : (
            <>
              <strong className="font-bold">WhatsApp link opened.</strong> Press Send inside
              WhatsApp to deliver (opening WhatsApp does not confirm delivery).{' '}
              {fallback.helperText}
            </>
          )}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss WhatsApp options"
          className="flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-lg p-1 text-[#0f766e] hover:bg-[#f0fdfa]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {onDownloadCard && (
          <button
            type="button"
            onClick={onDownloadCard}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#0d9488] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0f766e] sm:min-h-0"
          >
            <Download className="h-3 w-3" />
            {downloadLabel}
          </button>
        )}

        <button
          type="button"
          onClick={() => triggerWhatsAppLink(clickToChatUrl)}
          className={
            onDownloadCard
              ? 'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#0d9488] bg-[#f0fdfa] px-3 py-1.5 text-xs font-bold text-[#0f766e] hover:bg-[#ccfbf1] sm:min-h-0'
              : 'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#0d9488] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0f766e] sm:min-h-0'
          }
        >
          <RefreshCw className="h-3 w-3" />
          {openLabel || 'Try Again'}
        </button>

        <a
          href={fallback.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#0d9488] bg-[#f0fdfa] px-3 py-1.5 text-xs font-bold text-[#0f766e] hover:bg-[#ccfbf1] sm:min-h-0"
        >
          {fallback.actionLabel}
          <ExternalLink className="h-3 w-3" />
        </a>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-bold text-[#1f1629] hover:bg-slate-50 sm:min-h-0"
        >
          {copied ? (
            <Check className="h-3 w-3 text-[#0f766e]" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          {copied ? 'Copied!' : 'Copy Message'}
        </button>
      </div>
    </div>
  );
}
