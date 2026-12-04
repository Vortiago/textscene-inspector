export interface GradientTexture1D {
  readonly width: number;
  /** An RGBAF row that keeps a channel past 1, where RGBA8 clamps it. */
  readonly useHdr: boolean;
}
