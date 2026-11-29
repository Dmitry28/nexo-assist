const URL_PATTERN = /https?:\/\/\S+/i;
// Longer pastes are junk — and echoing them back would blow Telegram's 4096-char reply limit.
const MAX_URL_LENGTH = 2048;

/** `www.` is not part of a site's identity — drop it before comparing or canonicalizing a host. */
export const stripWww = (hostname: string): string => hostname.replace(/^www\./, '');

/** Return `url` with `key=value` set (added or replaced) — for building paginated page URLs. */
export function withParam(url: string, key: string, value: string): string {
  const next = new URL(url);
  next.searchParams.set(key, value);
  return next.toString();
}

/** Return `url` without the given query param — e.g. a pasted link carrying its own cursor. */
export function withoutParam(url: string, key: string): string {
  const next = new URL(url);
  next.searchParams.delete(key);
  return next.toString();
}

/** First http(s) URL found in the text (bounded length), or null. */
export function extractUrl(text: string): string | null {
  // NOTE: strip trailing punctuation glued by the greedy \S+ (e.g. "url).") — the URL is persisted.
  const url = text.match(URL_PATTERN)?.[0].replace(/[.,;:!?)\]}>]+$/, '') ?? null;
  return url !== null && url.length <= MAX_URL_LENGTH ? url : null;
}

// Ad-click ids a shared link picks up — like utm_*, they name the visit, never a search.
const CLICK_IDS = new Set(['fbclid', 'gclid', 'yclid']);

/**
 * Canonical form of a search URL for dedup: lowercased host without `www.`, `volatileParams`
 * (sort, paging — they don't name a search), `utm_*` and ad-click ids dropped, remaining params
 * sorted, no trailing slash or fragment. `volatileParams` is the subscription's source's own list.
 */
export function normalizeUrl(url: string, volatileParams: readonly string[]): string {
  const parsed = new URL(url);
  parsed.hash = '';
  parsed.hostname = stripWww(parsed.hostname);
  for (const key of [...parsed.searchParams.keys()]) {
    if (volatileParams.includes(key) || key.startsWith('utm_') || CLICK_IDS.has(key)) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.searchParams.sort();
  parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  return parsed.toString();
}

/** Whether the URL's hostname is `host` or one of its subdomains (e.g. re.kufar.by). */
export function matchesHost({ url, host }: { url: string; host: string }): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  // The host is only half the check. `new URL('javascript://kufar.by/x')` parses with hostname
  // `kufar.by`, so a scheme-blind match would accept it — and every caller (the adapters, the
  // redirect guard, the listing link that goes into an `<a href>`) means an http(s) address.
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  // An explicit (non-default) port could point the scraper at other services on the host.
  if (parsed.port !== '') return false;
  const hostname = stripWww(parsed.hostname);
  return hostname === host || hostname.endsWith(`.${host}`);
}
