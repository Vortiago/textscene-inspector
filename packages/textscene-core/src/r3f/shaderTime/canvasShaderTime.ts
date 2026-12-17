import type * as THREE from 'three';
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
  useFrame(({ gl, clock }, step) => {
    const playback = isEditorHint ? editorPlayback(transport) : RUNNING_GAME_PLAYBACK;
    canvasShaderTime(gl).advance(clock.elapsedTime, playback, step, rolloverSeconds);
  });
  return null;
}

/** A running game's `TIME` never stops (`renderer_compositor_rd.cpp:111`), whatever the controls hold. */
const RUNNING_GAME_PLAYBACK: Playback = { hasPlayer: false, playState: 'playing', playhead: 0, seeks: 0 };

/** The editor's `TIME` moves only with the Animation controls, where Godot's editor keeps redrawing it. */
function editorPlayback(transport: AnimationTransport): Playback {
  return {
    hasPlayer: true,
    playState: transport.hasPlayer ? transport.playState : 'paused',
    playhead: transport.time,
    seeks: transport.seeks,
  };
}
