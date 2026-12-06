/** Vite `base`, always `/` or a project path that ends with `/`. */
export function viteBase(): string {
  const raw = import.meta.env.BASE_URL || "/";
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/**
 * React Router basename. Root hosting (Lovable, local dev) leaves this unset.
 * A Pages project path such as `/webvoltex/` becomes `/webvoltex`.
 */
export function routerBasename(base = viteBase()): string | undefined {
  if (!base || base === "/") return undefined;
  return base.replace(/\/$/, "");
}

/**
 * Supabase email-confirmation redirect.
 * Root deploys stay on `window.location.origin` (no trailing slash) so an
 * existing allow-list entry still matches. Subpath deploys include the base.
 */
export function authRedirectUrl(origin = typeof window !== "undefined" ? window.location.origin : "", base = viteBase()): string {
  if (!base || base === "/") return origin;
  return new URL(base, origin).href;
}
