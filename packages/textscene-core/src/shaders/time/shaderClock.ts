import { DEFAULT_TIME_ROLLOVER_SECONDS } from '../../godot/rendering/rendering.js';

/** `TIME` as `RendererCompositorRD::begin_frame` moves it (`renderer_compositor_rd.cpp:107`). */
export class ShaderClock {
  /** A double, as Godot's `time` is. Written only by `advance` and `set`. */
  private seconds = 0;

  constructor(private readonly rolloverSeconds = DEFAULT_TIME_ROLLOVER_SECONDS) {}

  get time(): number {
    return this.seconds;
  }

  /** A frame of `step` seconds, before the frame draws: Godot's `Math::fmod`, which `%` is for doubles. */
  advance(step: number): number {
    return this.set(this.seconds + step);
  }

  set(seconds: number): number {
    this.seconds = seconds % this.rolloverSeconds;
    return this.seconds;
  }
}
