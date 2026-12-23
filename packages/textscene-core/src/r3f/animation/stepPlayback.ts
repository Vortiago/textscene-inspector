/**
 * A pure per-frame reducer: from the previous and current play state and the
 * playhead, it decides which transition fired and what the driver does next.
 * Each driver's `useFrame` calls it and carries out the returned command.
 */
import type { PlayState } from '../contexts/AnimationTransportContext';

export interface StepPlaybackInput {
  prevState: PlayState;
  state: PlayState;
  /** True when a pause must sample the pose again: the playhead moved, or the mixer is new. */
  needsSample: boolean;
  /** True when the selected clip changed this frame. */
  clipChanged: boolean;
  /** True when a call set the playhead this frame. */
  isPlayheadSet: boolean;
}

/** 'seek' samples the pose while paused, 'hold-paused' keeps it, and 'none' is already stopped. */
type PlaybackCommand = 'ensure-playing' | 'seek' | 'hold-paused' | 'stop-and-restore' | 'none';

interface StepPlaybackResult {
  command: PlaybackCommand;
  /** A start, a resume, a clip switch or a set playhead: the playhead starts from the transport's time. */
  resume: boolean;
  /** On a playing → paused edge that seeks nowhere, the live time replaces a stale throttled report. */
  flushTime: boolean;
}

/** @perFrame */
export function stepPlayback(input: StepPlaybackInput): StepPlaybackResult {
  const { prevState, state, needsSample, clipChanged, isPlayheadSet } = input;

  switch (state) {
    case 'playing': {
      // Fresh entry: was not playing before, or the clip switched mid-play.
      const resume = prevState !== 'playing' || clipChanged || isPlayheadSet;
      return { command: 'ensure-playing', resume, flushTime: false };
    }

    case 'paused': {
      // Flush only on the playing → paused edge, and not over a seek the same step makes.
      const flushTime = prevState === 'playing' && !isPlayheadSet;
      const command = needsSample || isPlayheadSet ? 'seek' : 'hold-paused';
      return { command, resume: false, flushTime };
    }

    case 'stopped': {
      // Only emit stop-and-restore on the first stopped frame (transition
      // edge). Subsequent stopped frames are no-ops to avoid double-restore.
      if (prevState !== 'stopped') {
        return { command: 'stop-and-restore', resume: false, flushTime: false };
      }
      return { command: 'none', resume: false, flushTime: false };
    }
  }
}
