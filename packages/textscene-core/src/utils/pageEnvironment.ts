/** What the code reads of the page it draws for. A render worker's own location is its script's. */
export interface PageEnvironment {
  url: string;
  hasTouchscreen: boolean;
  /** A worker starts its own clock later than the page that times an edit. */
  timeOrigin?: number;
}

/** Written only by `servePageEnvironment`, in a render worker, before its first stage mounts. */
let served: PageEnvironment | null = null;

export function servePageEnvironment(environment: PageEnvironment | null): void {
  served = environment;
}

/**
 * The page URL's query, with its `?`, or empty where there is no page.
 * @notPerFrame a caller keeps the first answer
 *
 * @canonical The page URL's query, on the page or in a render worker
 */
export function pageSearch(): string {
  const { url } = pageEnvironment();
  return url ? new URL(url).search : '';
}

/**
 * @canonical What a render worker knows of its page
 */
export function pageEnvironment(): PageEnvironment {
  if (served) return served;
  const page = globalThis.window;
  if (!page) return { url: '', hasTouchscreen: false };
  return { url: page.location.href, hasTouchscreen: 'ontouchstart' in page };
}
