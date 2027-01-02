import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isBusy?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  isBusy = false,
  destructive = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isBusy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#13202B]/45 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => {
        if (!isBusy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#DCE3EB] bg-white p-5 sm:p-6 shadow-xl animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 sm:gap-4">
          <div className="flex min-w-0 items-start gap-3">
            {destructive && (
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[#B42318]">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
            )}
            <div className="min-w-0">
              <h3 id="confirm-dialog-title" className="text-base font-bold text-[#13202B]">
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#526474]">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg p-1.5 text-[#526474] hover:bg-[#EBF1F6] hover:text-[#13202B] disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="min-h-[42px] w-full rounded-xl border border-[#DCE3EB] bg-white px-4 py-2 text-sm font-medium text-[#394B5A] transition hover:bg-[#F5F7FA] disabled:opacity-50 whitespace-nowrap shrink-0 sm:min-h-0 sm:w-auto"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={`min-h-[42px] w-full rounded-xl px-4 py-2 text-sm font-bold text-white transition disabled:opacity-60 whitespace-nowrap shrink-0 sm:min-h-0 sm:w-auto ${
              destructive
                ? 'bg-[#BE123C] hover:bg-[#9F1239]'
                : 'bg-gradient-to-r from-[#E11D48] to-[#F97316] hover:brightness-105'
            }`}
          >
            {isBusy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
