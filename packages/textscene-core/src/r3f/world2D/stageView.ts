export interface StageView {
  pan: { x: number; y: number };
  /** The stage's CSS scale: a canvas pixel p lands on screen at pan + p * zoom. */
  zoom: number;
}

/** The view before the stage lays out, which a fit then replaces. */
export const UNFITTED_VIEW: StageView = { pan: { x: 0, y: 0 }, zoom: 1 };
