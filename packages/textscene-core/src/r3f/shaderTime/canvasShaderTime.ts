import type * as THREE from 'three';
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { PlaybackShaderTime, ShaderClock, type Playback } from '../../shaders/time/shaderClock.js';
import { perObject } from '@textscene/utils/perObject';
import { useAnimationTransport, type AnimationTransport } from '../contexts/AnimationTransportContext.js';
import { useIsEditorHint } from '../contexts/EditorHintContext.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { projectTimeRolloverSeconds } from '../../parser/projectSettingsParser.js';

/** One `TIME` for every shader a renderer draws, as Godot keeps one (`renderer_compositor_rd.cpp:111`). */
class CanvasShaderTime {
  /** Written only by `advance`. */
  private playbackTime = new PlaybackShaderTime(new ShaderClock());
  private rolloverSeconds: number | undefined;
  /** The frame that last advanced the clock, so each frame advances it once whoever asks. */
  private advancedFrame: number | undefined;
  /** `TIME` of the frame now drawing. */
  time = 0;
  /** Grows by one with each frame whose `TIME` a stop or a seek moved, as `PlaybackShaderTime.jumps`. */
  jumps = 0;

  /** Moves `TIME` for `frame` by `step` seconds under `playback`, once per frame. */
  advance(frame: number, playback: Playback, step: number, rolloverSeconds: number): void {
    if (frame === this.advancedFrame) return;
    this.advancedFrame = frame;
    if (rolloverSeconds !== this.rolloverSeconds) {
      this.rolloverSeconds = rolloverSeconds;
      const clock = new ShaderClock(rolloverSeconds);
      clock.set(this.time);
      this.playbackTime = new PlaybackShaderTime(clock);
    }
    const jumpsBefore = this.playbackTime.jumps;
    this.time = this.playbackTime.frame(playback, step);
    if (this.playbackTime.jumps !== jumpsBefore) this.jumps += 1;
  }
}

/** The shader time of each renderer, which lives as long as the renderer. */
export const canvasShaderTime = perObject((_gl: THREE.WebGLRenderer) => new CanvasShaderTime());

/** Advances the renderer's `TIME` before each frame, mounted once by each canvas. */
export function ShaderTimeFrame(): null {
  const transport = useAnimationTransport();
  const isEditorHint = useIsEditorHint();
  const { settings } = useProjectSettings();
  const rolloverSeconds = projectTimeRolloverSeconds(settings);
  const playback = useMemo(() => ({ ...NO_CONTROLS }), []);
  useFrame(({ gl, clock }, step) => {
    if (isEditorHint) readControls(playback, transport);
    // Godot's editor redraws a `TIME` shader every frame (renderer_canvas_render_rd.cpp:913): ours holds it.
    const heldStep = isEditorHint && !transport.hasPlayer ? 0 : step;
    canvasShaderTime(gl).advance(clock.elapsedTime, playback, heldStep, rolloverSeconds);
  });
  return null;
}

/** A running game passes no controls, so its `TIME` never stops (`renderer_compositor_rd.cpp:111`). */
const NO_CONTROLS: Playback = { hasPlayer: false, playState: 'stopped', playhead: 0, seeks: 0 };

function readControls(playback: Writable<Playback>, transport: AnimationTransport): void {
  playback.hasPlayer = transport.hasPlayer;
  playback.playState = transport.playState;
  playback.playhead = transport.time;
  playback.seeks = transport.seeks;
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };
