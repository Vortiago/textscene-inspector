import { isDrawnPart, type DrawnPart } from './frameRecording.js';

/** `?without=shadows` draws each frame without that part, for a device with no console to compare. */
export function drawnWithoutOf(search: string): DrawnPart | null {
  const part = new URLSearchParams(search).get('without');
  return part !== null && isDrawnPart(part) ? part : null;
}

/** Read once, when the module loads, so every frame of the page draws the same parts. */
const LOADED_WITHOUT: DrawnPart | null =
  typeof window === 'undefined' ? null : drawnWithoutOf(window.location.search);

export const pageDrawsWithout = (part: DrawnPart): boolean => LOADED_WITHOUT === part;
