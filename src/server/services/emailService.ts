const BREVO_EMAIL_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const DEFAULT_SENDER_NAME = 'Birthday Reminder';
const BREVO_REQUEST_TIMEOUT_MS = 10_000;

export interface SendPasswordResetEmailParams {
  toEmail: string;
  rawToken: string;
  fallbackBaseUrl?: string;
}

export interface SendPasswordResetEmailResult {
  ok: boolean;
  status?: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeBaseUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === 'MY_APP_URL') return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function buildPasswordResetUrl(rawToken: string, fallbackBaseUrl?: string): string {
  const baseUrl = sanitizeBaseUrl(process.env['APP_URL']) || sanitizeBaseUrl(fallbackBaseUrl);
  const encodedToken = encodeURIComponent(rawToken);
  return `${baseUrl}/reset-password?token=${encodedToken}`;
}

export function buildPasswordResetEmailHtml(resetUrl: string): string {
  const safeHref = escapeHtml(resetUrl);
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset your password</title>
  </head>
  <body style="margin:0;padding:0;background-color:#FFFBF7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F1629;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background-color:#FFFFFF;border:1px solid #F1DFE7;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="height:4px;background:linear-gradient(90deg,#E11D48,#EC4899,#F97316);"></td>
            </tr>
            <tr>
              <td style="padding:32px 28px;">
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:800;color:#1F1629;">
                  Reset your password
                </h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#4A3F57;">
                  We received a request to reset your password. Click the button below to choose a new password.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 22px;">
                  <tr>
                    <td align="center" style="border-radius:12px;background-color:#E11D48;">
                      <a href="${safeHref}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">
                        Reset password
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#6C5F79;">
                  This link expires in 30 minutes and can only be used once. If you did not request a password reset, you can safely ignore this email.
                </p>
                <p style="margin:18px 0 0;padding-top:16px;border-top:1px solid #F1DFE7;font-size:12px;line-height:1.5;color:#6C5F79;word-break:break-all;">
                  If the button does not work, copy and paste this link into your browser:<br />
                  <a href="${safeHref}" style="color:#BE123C;text-decoration:underline;">${safeHref}</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function redactSensitiveText(text: string, apiKey: string, rawToken: string): string {
  let cleaned = text;
  if (apiKey) {
    cleaned = cleaned.split(apiKey).join('[REDACTED_API_KEY]');
  }
  if (rawToken) {
    cleaned = cleaned.split(rawToken).join('[REDACTED_TOKEN]');
    const encoded = encodeURIComponent(rawToken);
    if (encoded !== rawToken) {
      cleaned = cleaned.split(encoded).join('[REDACTED_TOKEN]');
    }
  }
  return cleaned;
}

function extractBrevoErrorMessage(rawBody: string): string {
  if (!rawBody) return 'Empty response body';
  try {
    const parsed = JSON.parse(rawBody) as { message?: unknown; code?: unknown };
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      const codePrefix = typeof parsed.code === 'string' && parsed.code ? `[${parsed.code}] ` : '';
      return `${codePrefix}${parsed.message.trim()}`;
    }
  } catch {
    // Fall back to plain text body snippet
  }
  return rawBody.slice(0, 500).trim();
}

export async function sendPasswordResetEmail(
  params: SendPasswordResetEmailParams,
): Promise<SendPasswordResetEmailResult> {
  const apiKey = (process.env['BREVO_API_KEY'] || '').trim();
  const senderEmail = (process.env['BREVO_SENDER_EMAIL'] || '').trim();
  const senderName = (process.env['BREVO_SENDER_NAME'] || '').trim() || DEFAULT_SENDER_NAME;

  if (!apiKey) {
    console.error('Brevo password reset email skipped: BREVO_API_KEY is not configured.');
    return { ok: false };
  }
  if (!senderEmail) {
    console.error('Brevo password reset email skipped: BREVO_SENDER_EMAIL is not configured.');
    return { ok: false };
  }

  const resetUrl = buildPasswordResetUrl(params.rawToken, params.fallbackBaseUrl);
  if (!/^https?:\/\//i.test(resetUrl)) {
    console.error(
      'Brevo password reset email skipped: APP_URL is missing or invalid (expected http/https origin).',
    );
    return { ok: false };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), BREVO_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(BREVO_EMAIL_ENDPOINT, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: {
          name: senderName,
          email: senderEmail,
        },
        to: [{ email: params.toEmail }],
        subject: 'Reset your password',
        htmlContent: buildPasswordResetEmailHtml(resetUrl),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const rawBody = await response.text().catch(() => '');
      const errorMessage = redactSensitiveText(
        extractBrevoErrorMessage(rawBody),
        apiKey,
        params.rawToken,
      );
      console.error(
        `Brevo password reset email failed (HTTP ${response.status}): ${errorMessage}`,
      );
      return { ok: false, status: response.status };
    }

    return { ok: true, status: response.status };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err ?? 'Unknown error');
    const safeMessage = redactSensitiveText(message, apiKey, params.rawToken);
    console.error(`Brevo password reset email request error: ${safeMessage}`);
    return { ok: false };
  } finally {
    clearTimeout(timeout);
  }
}
