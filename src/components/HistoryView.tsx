import { useMemo, useState } from 'react';
import { Bell, CalendarClock, History, Mail, MessageCircle } from 'lucide-react';
import type { NotificationLogDTO } from '../shared/types';

interface HistoryViewProps {
  logs: NotificationLogDTO[];
}

const CHANNEL_FILTERS = [
  { id: 'all', label: 'All channels' },
  { id: 'web_push', label: 'Web Push' },
  { id: 'whatsapp_share_link', label: 'WhatsApp Links' },
  { id: 'surprise_reminder', label: 'Surprise Reminders' },
  { id: 'email', label: 'Order Emails' },
];

const STATUS_STYLE: Record<string, string> = {
  sent: 'bg-[#f0fdfa] text-[#0f766e] border-[#99f6e4]',
  test: 'bg-[#f0f9ff] text-[#0369a1] border-[#bae6fd]',
  opened: 'bg-[#fefce8] text-[#a16207] border-[#fde047]',
  skipped: 'bg-[#faf5ff] text-[#7e22ce] border-[#e9d5ff]',
  failed: 'bg-red-50 text-[#b42318] border-red-200',
};

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === 'email') return <Mail className="h-4 w-4 text-[#0284c7]" />;
  if (channel === 'whatsapp_share_link' || channel === 'whatsapp_business') {
    return <MessageCircle className="h-4 w-4 text-[#0d9488]" />;
  }
  if (channel === 'surprise_reminder') return <CalendarClock className="h-4 w-4 text-[#f97316]" />;
  return <Bell className="h-4 w-4 text-[#e11d48]" />;
}

export function HistoryView({ logs }: HistoryViewProps) {
  const [channelFilter, setChannelFilter] = useState('all');

  const filtered = useMemo(
    () => (channelFilter === 'all' ? logs : logs.filter((l) => l.channel === channelFilter)),
    [logs, channelFilter],
  );

  return (
    <div className="space-y-5 animate-fade-in">
      <section className="rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm sm:p-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0284c7]">
          Delivery Audit
        </p>
        <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#1f1629] sm:text-2xl">
          Delivery & Message History
        </h2>
        <p className="mt-1 text-sm text-[#6c5f79]">
          Track every reminder push notification, WhatsApp share link prepared, scheduled surprise,
          and transactional gift-order email sent to you. Note: WhatsApp share links appear as
          &ldquo;opened&rdquo; because sending happens inside WhatsApp.
        </p>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:overflow-visible sm:pb-0">
          {CHANNEL_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setChannelFilter(f.id)}
              className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-bold transition sm:min-h-0 ${
                channelFilter === f.id
                  ? 'border-[#0284c7] bg-[#f0f9ff] text-[#0369a1]'
                  : 'border-[#f1dfe7] bg-white text-[#4a3f57] hover:bg-[#fff7ed]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#f1dfe7] bg-white p-10 text-center">
            <History className="mx-auto h-8 w-8 text-[#0284c7]" />
            <p className="mt-3 text-sm font-bold text-[#1f1629]">No delivery events yet</p>
            <p className="mt-1 text-xs text-[#6c5f79]">
              Sent reminders, WhatsApp links, and gift-order notifications will appear here
              automatically.
            </p>
          </div>
        ) : (
          filtered.map((log) => (
            <article
              key={log.id}
              className="flex flex-col gap-2 rounded-2xl border border-[#f1dfe7] bg-white p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fffbf7] ring-1 ring-[#f1dfe7]">
                  <ChannelIcon channel={log.channel} />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-sm font-bold text-[#1f1629]">{log.title}</h3>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
                        STATUS_STYLE[log.status] ?? 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {log.status}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words text-xs text-[#4a3f57]">{log.body}</p>
                  <p className="mt-1 break-words text-[11px] text-[#6c5f79]">
                    Channel: {log.channel.replace(/_/g, ' ')}
                    {log.recipient ? ` · To: ${log.recipient}` : ''}
                    {log.personName ? ` · ${log.personName}` : ''}
                    {log.attempts > 1 ? ` · ${log.attempts} attempts` : ''}
                  </p>
                  {log.errorMessage && (
                    <p className="mt-1.5 break-words rounded-lg bg-red-50 px-2.5 py-1 text-[11px] text-[#b42318]">
                      {log.errorMessage}
                    </p>
                  )}
                </div>
              </div>
              <time className="shrink-0 text-[11px] font-medium text-[#6c5f79]">
                {new Date(log.sentAt).toLocaleString()}
              </time>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
