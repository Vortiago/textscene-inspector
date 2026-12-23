export const renderThreadFlag = { 'render-thread': { type: 'string' } };

/** @canonical the thread a performance command draws the view on: `page`, or undefined for the render worker */
export function renderThreadOption(thread) {
  if (thread === undefined || thread === 'page') return thread;
  throw new Error(`expected --render-thread page, got "${thread}"`);
}

/** The URL parameters and report fields that name the thread, none for the render worker. */
export const renderThreadParams = (renderThread) => (renderThread ? { renderThread } : {});

/** @canonical draw a preview of either host on the page's thread, before its app starts a render worker */
export function drawOnPageThread() {
  // Both hosts read the prototype, and the webview takes no URL parameter.
  delete globalThis.HTMLCanvasElement?.prototype.transferControlToOffscreen;
}
