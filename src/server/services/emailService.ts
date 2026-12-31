import nodemailer from 'nodemailer';
import { sanitizeExternalUrl } from '../../shared/geo.ts';

export interface EmailConfigStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'none';
}

export function getEmailConfigStatus(): EmailConfigStatus {
  if (
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS &&
    process.env.EMAIL_FROM
  ) {
    return { configured: true, provider: 'smtp' };
  }
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    return { configured: true, provider: 'resend' };
  }
  return { configured: false, provider: 'none' };
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export type GiftTransactionEmailType =
  | 'order_confirmation'
  | 'payment_receipt'
  | 'cancellation_refund'
  | 'delivery_status'
  | 'purchase_summary';

const TRANSACTION_TYPE_LABELS: Record<GiftTransactionEmailType, string> = {
  order_confirmation: 'Order Confirmation',
  payment_receipt: 'Payment Receipt',
  cancellation_refund: 'Cancellation & Refund Update',
  delivery_status: 'Delivery Status Update',
  purchase_summary: 'Purchase Summary',
};

export interface SendGiftTransactionEmailInput {
  /** Defaults to the sender's email address so the recipient's surprise is not spoiled. */
  toSenderEmail: string;
  type: GiftTransactionEmailType;
  orderReference: string;
  summary: string;
  vendorName?: string | null;
  recipientFirstName?: string | null;
  amountFormatted?: string | null;
  orderDetailsUrl?: string | null;
  subjectOverride?: string;
}

export interface EmailSendResult {
  sent: boolean;
  provider: 'smtp' | 'resend' | 'none';
  messageId?: string;
  error?: string;
}

function buildTransactionHtmlEmail(input: SendGiftTransactionEmailInput): string {
  const label = TRANSACTION_TYPE_LABELS[input.type];
  const safeLabel = escapeHtml(label);
  const safeOrderRef = escapeHtml(input.orderReference);
  const safeSummary = escapeHtml(input.summary).replace(/\n/g, '<br />');
  const safeVendor = input.vendorName ? escapeHtml(input.vendorName) : null;
  const safeRecipient = input.recipientFirstName ? escapeHtml(input.recipientFirstName) : null;
  const safeAmount = input.amountFormatted ? escapeHtml(input.amountFormatted) : null;
  const safeDetailsUrl = sanitizeExternalUrl(input.orderDetailsUrl);

  const metaRows = [
    `<p style="margin:0 0 6px;font-size:13px;color:#4a3f57;"><strong>Order ID:</strong> ${safeOrderRef}</p>`,
    safeVendor
      ? `<p style="margin:0 0 6px;font-size:13px;color:#4a3f57;"><strong>Vendor:</strong> ${safeVendor}</p>`
      : '',
    safeRecipient
      ? `<p style="margin:0 0 6px;font-size:13px;color:#4a3f57;"><strong>Surprise for:</strong> ${safeRecipient}</p>`
      : '',
    safeAmount
      ? `<p style="margin:0 0 6px;font-size:13px;color:#4a3f57;"><strong>Amount:</strong> ${safeAmount}</p>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f1629;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
      <tr>
        <td style="padding:20px 28px;background:#1f1629;color:#ffffff;">
          <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#f9a8d4;">Birthday Buddy · Gift Orders</p>
          <h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;">${safeLabel}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;">
          <div style="margin:0 0 18px;padding:14px 16px;background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;">
            ${metaRows}
          </div>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.65;color:#334155;">${safeSummary}</p>
          ${
            safeDetailsUrl
              ? `<a href="${escapeHtml(safeDetailsUrl)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#0284c7;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;">View Order Details</a>`
              : ''
          }
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px;background:#f1f5f9;font-size:11px;color:#64748b;">
          Sent privately to the sender to protect the birthday surprise.
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/**
 * Dispatches transactional gift/cake order emails exclusively to the sender.
 * Ready for future authorized vendor/payment/delivery API integrations.
 * Never fabricates order confirmations or delivery updates.
 */
export async function sendGiftTransactionEmail(
  input: SendGiftTransactionEmailInput,
): Promise<EmailSendResult> {
  const status = getEmailConfigStatus();
  if (!status.configured) {
    return {
      sent: false,
      provider: 'none',
      error:
        'Transactional email delivery is not configured yet. Add SMTP credentials or RESEND_API_KEY and EMAIL_FROM in server environment variables.',
    };
  }

  const label = TRANSACTION_TYPE_LABELS[input.type];
  const subject = input.subjectOverride?.trim() || `Birthday Buddy ${label} — #${input.orderReference}`;
  const html = buildTransactionHtmlEmail(input);
  const safeDetailsUrl = sanitizeExternalUrl(input.orderDetailsUrl);
  const textBody = [
    `Birthday Buddy — ${label}`,
    `Order ID: ${input.orderReference}`,
    input.vendorName ? `Vendor: ${input.vendorName}` : '',
    input.recipientFirstName ? `Surprise for: ${input.recipientFirstName}` : '',
    input.amountFormatted ? `Amount: ${input.amountFormatted}` : '',
    '',
    input.summary,
    safeDetailsUrl ? `\nView order details: ${safeDetailsUrl}` : '',
    '',
    'Sent privately to the sender to protect the birthday surprise.',
  ]
    .filter(Boolean)
    .join('\n');

  if (status.provider === 'smtp') {
    try {
      const port = Number(process.env.SMTP_PORT || '587');
      const secure = process.env.SMTP_SECURE === 'true' || port === 465;
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      const info = await transporter.sendMail({
        from: process.env.EMAIL_FROM,
        to: input.toSenderEmail,
        subject,
        text: textBody,
        html,
      });

      return { sent: true, provider: 'smtp', messageId: info.messageId };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'SMTP delivery failed.';
      return { sent: false, provider: 'smtp', error: msg };
    }
  }

  // Optional Resend HTTP provider
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [input.toSenderEmail],
        subject,
        html,
        text: textBody,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return {
        sent: false,
        provider: 'resend',
        error: `Email provider returned ${response.status}: ${errText.slice(0, 200)}`,
      };
    }

    const data = (await response.json()) as { id?: string };
    return { sent: true, provider: 'resend', messageId: data.id };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Email provider request failed.';
    return { sent: false, provider: 'resend', error: msg };
  }
}
