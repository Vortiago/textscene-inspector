import type * as THREE from 'three';
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { PlaybackShaderTime, ShaderClock, type Playback } from '../../shaders/time/shaderClock.js';
import { perObject } from '@textscene/utils/perObject';
import {
  useAnimationTransport,
  useHasHostControls,
  type AnimationTransport,
} from '../contexts/AnimationTransportContext.js';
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
  const hasHostControls = useHasHostControls();
  const followsControls = isEditorHint && hasHostControls;
  const { settings } = useProjectSettings();
  const rolloverSeconds = projectTimeRolloverSeconds(settings);
  const controls = useRef<Writable<Playback>>({ ...NO_CONTROLS }).current;
  useFrame(({ gl, clock }, step) => {
    const playback = followsControls ? readControls(controls, transport) : NO_CONTROLS;
    // An editor view with no player selected holds `TIME`, a departure (renderer_canvas_render_rd.cpp:913).
    const heldStep = followsControls && !transport.hasPlayer ? 0 : step;
    canvasShaderTime(gl).advance(clock.elapsedTime, playback, heldStep, rolloverSeconds);
  });
  return null;
}

/** A running game, or a page with no host controls, never stops `TIME`, as `ShaderClock` ports it. */
const NO_CONTROLS: Playback = { hasPlayer: false, playState: 'stopped', playhead: 0, seeks: 0 };

function readControls(controls: Writable<Playback>, transport: AnimationTransport): Playback {
  controls.hasPlayer = transport.hasPlayer;
  controls.playState = transport.playState;
  controls.playhead = transport.time;
  controls.seeks = transport.seeks;
  return controls;
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };
