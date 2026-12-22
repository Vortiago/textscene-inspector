import type * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ShaderClock } from '../../shaders/time/shaderClock.js';
import { perObject } from '@textscene/utils/perObject';
import { useViewShow } from '../viewShow/ViewShowContext.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { projectTimeRolloverSeconds } from '../../parser/projectSettingsParser.js';

/** One `TIME` for every shader a renderer draws, as Godot keeps one (`renderer_compositor_rd.cpp:111`). */
class CanvasShaderTime {
  /** Written only by `advance`. */
  private clock = new ShaderClock();
  private rolloverSeconds: number | undefined;
  /** The frame that last advanced the clock, so each frame advances it once whoever asks. */
  private advancedFrame: number | undefined;
  frame = 0;
  /** `TIME` of the frame now drawing. */
  time = 0;
  /** Seconds `TIME` moved in the frame now drawing: 0 for a frame that held or set it. */
  step = 0;
  /** Grows by one with each frame whose `TIME` a `set` moved, which Godot's clock never does. */
  jumps = 0;

  /** Moves `TIME` for `frame` by `step` seconds, once per frame. */
  advance(frame: number, step: number, rolloverSeconds: number): void {
    if (!this.isNewFrame(frame)) return;
    this.followRollover(rolloverSeconds);
    this.time = this.clock.advance(step);
    this.step = step;
  }

  /** Sets `TIME` for `frame` to `seconds`, wrapped, once per frame. */
  set(frame: number, seconds: number, rolloverSeconds: number): void {
    if (!this.isNewFrame(frame)) return;
    this.followRollover(rolloverSeconds);
    const before = this.time;
    this.time = this.clock.set(seconds);
    this.step = 0;
    if (this.time !== before) this.jumps += 1;
  }

  /** Marks `frame` as moved, false for a frame that already moved the clock. */
  private isNewFrame(frame: number): boolean {
    if (frame === this.advancedFrame) return false;
    this.advancedFrame = frame;
    this.frame++;
    return true;
  }

  /** Keeps the time, wrapped, on a clock at the project's rollover. */
  private followRollover(rolloverSeconds: number): void {
    if (rolloverSeconds === this.rolloverSeconds) return;
    this.rolloverSeconds = rolloverSeconds;
    this.clock = new ShaderClock(rolloverSeconds);
    this.clock.set(this.time);
  }
}

/** Written only by `pinShaderTime`. Null lets each view's clock run. */
let pinnedSeconds: number | null = null;

/**
 * Holds every view of this thread at `seconds` of `TIME`, for a capture; null frees it.
 *
 * @canonical Pin the shader TIME of this thread's views
 */
export function pinShaderTime(seconds: number | null): void {
  pinnedSeconds = seconds;
}

/** The seconds `pinShaderTime` holds this thread's views at, or null while their clocks run. */
export function pinnedShaderTime(): number | null {
  return pinnedSeconds;
}

/** The shader time of each renderer, which lives as long as the renderer. */
export const canvasShaderTime = perObject((_gl: THREE.WebGLRenderer) => new CanvasShaderTime());

/** Advances the renderer's `TIME` while the view plays shaders, mounted once by each canvas. */
export function ShaderTimeFrame(): null {
  const { playShaders } = useViewShow();
  const { settings } = useProjectSettings();
  const rolloverSeconds = projectTimeRolloverSeconds(settings);
  useFrame(({ gl, clock }, step) => {
    const time = canvasShaderTime(gl);
    if (pinnedSeconds !== null) time.set(clock.elapsedTime, pinnedSeconds, rolloverSeconds);
    // Godot's editor always moves `TIME` (renderer_canvas_render_rd.cpp:913), and ours can hold it.
    else time.advance(clock.elapsedTime, playShaders ? step : 0, rolloverSeconds);
  });
  return null;
}
