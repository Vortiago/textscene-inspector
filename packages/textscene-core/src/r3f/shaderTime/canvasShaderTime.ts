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
  /** `TIME` of the frame now drawing. */
  time = 0;

  /** Moves `TIME` for `frame` by `step` seconds, once per frame. */
  advance(frame: number, step: number, rolloverSeconds: number): void {
    if (frame === this.advancedFrame) return;
    this.advancedFrame = frame;
    if (rolloverSeconds !== this.rolloverSeconds) {
      this.rolloverSeconds = rolloverSeconds;
      this.clock = new ShaderClock(rolloverSeconds);
      this.clock.set(this.time);
    }
    this.time = this.clock.advance(step);
  }
}

/** The shader time of each renderer, which lives as long as the renderer. */
export const canvasShaderTime = perObject((_gl: THREE.WebGLRenderer) => new CanvasShaderTime());

/** Advances the renderer's `TIME` while the view plays shaders, mounted once by each canvas. */
export function ShaderTimeFrame(): null {
  const { playShaders } = useViewShow();
  const { settings } = useProjectSettings();
  const rolloverSeconds = projectTimeRolloverSeconds(settings);
  useFrame(({ gl, clock }, step) => {
    // Godot's editor always moves `TIME` (renderer_canvas_render_rd.cpp:913), and ours can hold it.
    canvasShaderTime(gl).advance(clock.elapsedTime, playShaders ? step : 0, rolloverSeconds);
  });
  return null;
}
