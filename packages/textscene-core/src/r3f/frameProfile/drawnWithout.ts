import { pageSearch } from '../../utils/pageEnvironment.js';
import { isDrawnPart, type DrawnPart } from './frameRecording.js';

/** `?without=shadows` draws each frame without that part, for a device with no console to compare. */
function drawnWithoutOf(search: string): DrawnPart | null {
  const part = new URLSearchParams(search).get('without');
  return part !== null && isDrawnPart(part) ? part : null;
}

/** Read once, at the first frame, so every frame of the page draws the same parts. */
let pageWithout: DrawnPart | null | undefined;

export function pageDrawsWithout(part: DrawnPart): boolean {
  pageWithout ??= drawnWithoutOf(pageSearch());
  return pageWithout === part;
}
