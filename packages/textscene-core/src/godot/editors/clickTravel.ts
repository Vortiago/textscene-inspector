/** A pointer position in page pixels. */
export interface ClientPoint {
  clientX: number;
  clientY: number;
}

/**
 * Whether a press that moved from `press` to `at` stays a click: both Godot editors allow `maxTravel` px.
 *
 * @canonical Whether a press and release is a click, not a drag
 */
export function isClickTravel(press: ClientPoint, at: ClientPoint, maxTravel: number): boolean {
  return Math.hypot(at.clientX - press.clientX, at.clientY - press.clientY) <= maxTravel;
}
