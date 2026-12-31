/**
 * Authenticated API fetch wrapper using HTTP-only session cookies and
 * CSRF custom header protection. Never stores tokens in localStorage.
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, {
    credentials: init.credentials ?? 'same-origin',
    ...init,
    headers,
  });
}

/**
 * Safely reads a JSON API response after validating Content-Type and HTTP status.
 * Prevents raw "Unexpected token '<'" syntax errors when a proxy redirect or HTML error page is returned.
 */
export async function readJsonResponse<T = Record<string, unknown>>(
  res: Response,
  endpoint: string,
): Promise<T> {
  if (res.status === 204) {
    return {} as T;
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json') || contentType.includes('+json');

  if (!isJson) {
    const rawText = await res.text().catch(() => '');
    const looksHtml =
      contentType.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(rawText);
    const hitCookieGate =
      res.url.includes('__cookie_check') || /cookie check/i.test(rawText.slice(0, 500));

    if (hitCookieGate) {
      throw new Error(
        `Session cookie expired while calling ${endpoint} (HTTP ${res.status}). Please reload the page and try again.`,
      );
    }
    if (looksHtml) {
      const titleMatch = rawText.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
      const pageTitle = titleMatch ? ` — "${titleMatch[1].trim()}"` : '';
      throw new Error(
        `Expected JSON from ${endpoint}, but received an HTML page (HTTP ${res.status}${pageTitle}). Please reload the page or verify the backend server is reachable.`,
      );
    }
    throw new Error(
      `Unexpected response format from ${endpoint} (HTTP ${res.status}${contentType ? `, ${contentType}` : ''}).`,
    );
  }

  let data: T & { error?: string };
  try {
    data = (await res.json()) as T & { error?: string };
  } catch {
    throw new Error(`Invalid JSON returned by ${endpoint} (HTTP ${res.status}).`);
  }

  if (!res.ok) {
    throw new Error(data?.error || `Request to ${endpoint} failed (HTTP ${res.status}).`);
  }

  return data;
}
