import { callSource, runFirstInWorkers } from '../../e2e/runFirstInWorkers.mjs';
import { LoadTimeline, eventLine, isPrinted } from './loadTimeline.mjs';
import { installDrawRecorder, installPageRecorder, LOAD_TIMING_PREFIX } from './pageRecorder.mjs';

// Playwright's worker event can arrive after the opening draw. Install before the worker's module.
function startRecorder(target) {
  const args = [JSON.stringify(LOAD_TIMING_PREFIX), installDrawRecorder, runFirstInWorkers, callSource];
  return target.addInitScript({ content: `(${installPageRecorder})(${args.join(', ')});` });
}

/** Records loads for a subscriber or prints them with TEXTSCENE_LOAD_TIMING=1. Both slow first draws. */
export async function recordLoadTimingWhenOn(context, env, print = console.log, onEvent) {
  const enabled = env.TEXTSCENE_LOAD_TIMING === '1';
  if (!enabled && !onEvent) return;
  await startRecorder(context);
  context.on('page', (page) => printLoadTiming(page, print, onEvent, enabled));
}

/** As `recordLoadTimingWhenOn`, for a page already open: its frames loaded after this are recorded. */
export async function recordPageLoadTimingWhenOn(page, env, print = console.log) {
  if (env.TEXTSCENE_LOAD_TIMING !== '1') return;
  await startRecorder(page);
  printLoadTiming(page, print);
}

/** Prints each recorded line of `page`, and each load's summary when the page closes. */
function printLoadTiming(page, print, onEvent, isPrinting = true) {
  const log = (text) => print(`[load-timing] ${text}`);
  const timelines = new Map();
  // A frame's times count from its own start, so its lines name the frame.
  const logFor = (frame) =>
    frame === undefined ? log : (text) => log(`frame ${String(frame).slice(0, 4)} ${text}`);
  const logSummary = (summary, frame) => summary && logFor(frame)(summary);
  page.on('console', (message) => {
    const text = message.text();
    if (!text.startsWith(LOAD_TIMING_PREFIX)) return;
    let event;
    try {
      event = JSON.parse(text.slice(LOAD_TIMING_PREFIX.length));
      const line = eventLine(event);
      if (isPrinting) {
        if (!timelines.has(event.frame)) timelines.set(event.frame, new LoadTimeline());
        logSummary(timelines.get(event.frame).add(event), event.frame);
        if (isPrinted(event)) logFor(event.frame)(line);
      }
    } catch (error) {
      // A diagnostic never fails the harness it runs in: an unread line is printed with its reason.
      log(`unread line ${JSON.stringify(text)}: ${error.message}`);
      return;
    }
    try {
      onEvent?.(event);
    } catch (error) {
      log(`subscriber failed for ${event.kind}: ${error.message}`);
    }
  });
  page.on('close', () => timelines.forEach((timeline, frame) => logSummary(timeline.summary(), frame)));
}
