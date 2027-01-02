import { useEffect, useState } from 'react';
import { Download, Loader2, MessageCircle, Pencil, X } from 'lucide-react';

interface CardFinalPreviewModalProps {
  open: boolean;
  pngFile: File | null;
  preparing: boolean;
  error: string | null;
  onContinueEditing: () => void;
  onDownloadCard: () => void;
  onShareCard: () => void;
  onRetry?: () => void;
}

/**
 * Displays the ACTUAL generated lossless PNG file (not an HTML approximation) before
 * downloading or sharing so the user sees pixel-for-pixel what will be exported.
 */
export function CardFinalPreviewModal({
  open,
  pngFile,
  preparing,
  error,
  onContinueEditing,
  onDownloadCard,
  onShareCard,
  onRetry,
}: CardFinalPreviewModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !pngFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(pngFile);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, pngFile]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Final birthday card PNG preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1f1629]/70 p-3 sm:p-4 backdrop-blur-sm"
    >
      <div className="relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#f1dfe7] bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#f1dfe7] px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#ec4899]">
              Final PNG Preview
            </p>
            <h3 className="text-sm font-extrabold text-[#1f1629]">
              Ready to Download or Share
            </h3>
          </div>
          <button
            type="button"
            onClick={onContinueEditing}
            aria-label="Close preview"
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg p-1.5 text-[#6c5f79] hover:bg-[#fff1f2] hover:text-[#1f1629]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-[#fffbf7] p-4">
          {preparing || (!previewUrl && !error) ? (
            <div className="flex aspect-[3/4] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-[#f1dfe7] bg-white text-[#6c5f79]">
              <Loader2 className="h-7 w-7 animate-spin text-[#e11d48]" />
              <p className="mt-2.5 text-xs font-semibold">Generating high-resolution PNG…</p>
            </div>
          ) : error ? (
            <div className="flex aspect-[3/4] w-full flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-xs text-[#b42318]">
              <p className="font-bold">Could not generate card PNG</p>
              <p className="mt-1">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-4 rounded-xl bg-[#b42318] px-4 py-2 font-bold text-white"
                >
                  Retry Export
                </button>
              )}
            </div>
          ) : (
            <img
              src={previewUrl ?? ''}
              alt="Generated birthday card PNG preview"
              className="mx-auto block aspect-[3/4] w-full max-w-[360px] rounded-2xl border border-[#f1dfe7] bg-white object-contain shadow-lg"
            />
          )}

          <p className="mt-3 text-center text-[11px] leading-relaxed text-[#6c5f79]">
            Preview shows the exact generated 1200×1600 lossless PNG file used for downloading and
            sharing. External messaging apps may apply their own image compression.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-[#f1dfe7] bg-white px-4 py-3 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:py-3.5">
          <button
            type="button"
            onClick={onContinueEditing}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#f1dfe7] bg-white px-3.5 py-2.5 text-xs font-bold text-[#1f1629] hover:bg-[#fff7ed] sm:min-h-0"
          >
            <Pencil className="h-3.5 w-3.5" />
            Continue Editing
          </button>
          <button
            type="button"
            onClick={onDownloadCard}
            disabled={!pngFile || preparing}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#0d9488] bg-[#f0fdfa] px-3.5 py-2.5 text-xs font-bold text-[#0f766e] hover:bg-[#ccfbf1] disabled:opacity-50 sm:min-h-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download Card
          </button>
          <button
            type="button"
            onClick={onShareCard}
            disabled={!pngFile || preparing}
            className="col-span-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#0d9488] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#0f766e] disabled:opacity-50 sm:col-span-1 sm:min-h-0"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Share Card
          </button>
        </div>
      </div>
    </div>
  );
}
