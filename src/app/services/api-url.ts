/**
 * URL helpers that respect the <base href> injected at build time
 * (`ng build --base-href /neko/`).
 *
 * Without this, every fetch()/WebSocket() resolves against the document root
 * and breaks when the app is reverse-proxied under a sub-directory such as
 * https://example.com/neko/.
 */

/** Resolve an app-relative path (e.g. "/api/settings") against <base href>. */
export function apiUrl(path: string): string {
  const base =
    typeof document !== 'undefined' && document.baseURI ? document.baseURI : '/';
  return new URL(path.replace(/^\/+/, ''), base).href;
}

/** Same as apiUrl(), but with a ws:// or wss:// scheme. */
export function wsUrl(path: string): string {
  return apiUrl(path).replace(/^http/, 'ws');
}
