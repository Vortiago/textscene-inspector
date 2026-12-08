import { LoadTimeline, eventLine, isPrinted } from './loadTimeline.mjs';
import { installPageRecorder, LOAD_TIMING_PREFIX } from './pageRecorder.mjs';

/** Prints how `context`'s pages load when `TEXTSCENE_LOAD_TIMING=1`. Off by default: it slows first draws. */
export async function recordLoadTimingWhenOn(context, env, print = console.log) {
  if (env.TEXTSCENE_LOAD_TIMING !== '1') return;
  await context.addInitScript(installPageRecorder, LOAD_TIMING_PREFIX);
  const log = (text) => print(`[load-timing] ${text}`);
  context.on('page', (page) => {
    const timelines = new Map();
    const logSummary = (summary, frame) => summary && log(`${frameMark(frame)}${summary}`);
    page.on('console', (message) => {
      const text = message.text();
      if (!text.startsWith(LOAD_TIMING_PREFIX)) return;
      try {
        const event = JSON.parse(text.slice(LOAD_TIMING_PREFIX.length));
        const line = eventLine(event);
        if (!timelines.has(event.frame)) timelines.set(event.frame, new LoadTimeline());
        logSummary(timelines.get(event.frame).add(event), event.frame);
        if (isPrinted(event)) log(`${frameMark(event.frame)}${line}`);
      } catch (error) {
        // A diagnostic never fails the harness it runs in: an unread line is printed with its reason.
        log(`unread line ${JSON.stringify(text)}: ${error.message}`);
      }
    });
    page.on('close', () => timelines.forEach((timeline, frame) => logSummary(timeline.summary(), frame)));
  });
}

/** The mark of a frame's line, whose times count from the frame's own start. */
function frameMark(frame) {
  return frame === undefined ? '' : 'frame ';
}
