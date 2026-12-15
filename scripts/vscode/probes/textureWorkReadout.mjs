/** The webview gate's noise run reads the texture work probe and whether a render worker draws. */
/* global document */
// `document` exists only in the webview frame, where `frame.evaluate` runs this.
export default function textureWorkReadout() {
  const probe = globalThis.__textureWorkProbe;
  const drawsInWorker = document.querySelector('canvas[data-render-thread]') !== null;
  return probe ? { probe, drawsInWorker } : null;
}
