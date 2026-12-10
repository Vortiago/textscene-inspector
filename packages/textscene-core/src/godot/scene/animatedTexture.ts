export const ANIMATED_TEXTURE_COUNT_KEY = 'frames';
export const ANIMATED_TEXTURE_MAX_FRAMES = 256;
export const ANIMATED_TEXTURE_FRAME_KEY = /^frame_(0|[1-9]\d{0,2})\/(texture|duration)$/;

export interface AnimatedTexturePlayback {
  readonly frameCount: number;
  readonly startFrame: number;
  readonly pause: boolean;
  readonly oneShot: boolean;
  readonly speedScale: number;
  readonly durations: readonly number[];
}
