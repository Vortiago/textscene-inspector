/**
 * The transport-to-mixer playback loop of the AnimationPlayer (ADR-0011) and GLB
 * drivers: play advances and reports, pause samples the seek, stop restores the
 * pose. `stepPlayback` decides each frame, and this hook carries it out. Every time it reports or
 * seeks is a clip time (`clipTimeOf`), so the transport agrees with the pose on every pass of a loop.
 */
import { useCallback, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { AnimationAction, AnimationMixer } from 'three';
import type { PlayState, ReportOptions } from '../contexts/AnimationTransportContext';
import { releaseStoppedMixerOutputs } from './mixerOutputs';
import { useWriteMixerPose } from './useWriteMixerPose';
import { stepPlayback } from './stepPlayback';
import { isBackward } from '../../scene/playback/playbackTarget.js';
import {
  clipTimeOf,
  isOnReturnPass,
  seekAction,
  standAt,
  startAction,
  startBackwardPass,
  startForwardPass,
  switchLoopForward,
} from './actionHelpers';

export interface PlaybackLoopParams {
  playState: PlayState;
  selectedClip: string | null;
  transportTime: number;
  /** The transport's `seeks`: a change sets the playhead to `transportTime`. */
  seeks?: number;
  speedScale?: number;
  mixerRef: MutableRefObject<AnimationMixer | null>;
  actionsRef: MutableRefObject<Map<string, AnimationAction>>;
  /** A new input resamples the mixer on a held playhead. */
  mixerInputs?: unknown;
  /** Samples locals shared by a native animation track and a carried RemoteTransform3D. */
  moveMixer?: (action: AnimationAction, move: () => void) => void;
  /** Apply loop settings when a clip first becomes the selected action. */
  configureAction: (action: AnimationAction, clipName: string) => void;
  /**
   * A change (by `Object.is`) re-runs `configureAction` on the current action,
   * so a loop-override flip applies at once. Omitted, only a clip switch does.
   */
  reconfigureKey?: unknown;
  /**
   * Reports the playhead to the transport, which throttles it. The loop passes
   * `{ immediate: true }` once on the pause edge, so the paused readout is exact.
   */
  reportTime: (t: number, options?: ReportOptions) => void;
  /** Restore the authored pose when playback stops. */
  restore: () => void;
}

export function usePlaybackLoop(params: PlaybackLoopParams): void {
  const prevStateRef = useRef<PlayState>('stopped');
  const prevClipRef = useRef<string | null>(null);
  const prevTimeRef = useRef<number>(0);
  const prevReconfigureKeyRef = useRef<unknown>(undefined);
  // From 0, so a playhead set before the mount counts as set on the first frame.
  const prevSeeksRef = useRef(0);
  const previousInputs = useRef(params.mixerInputs);
  /** Written only by the frame below: the mixer it last drove. */
  const prevMixerRef = useRef<AnimationMixer | null>(null);
  /** Written only by the frame below: the clip time it last drew, and whether on a return pass. */
  const drawnRef = useRef({ time: 0, isOnReturnPass: false });

  /** Written only by the frame below: what the callbacks it hands to the mixer read. */
  const frameRef = useRef<{
    mixer: AnimationMixer | null;
    action: AnimationAction | null;
    clipName: string | null;
    delta: number;
  }>({ mixer: null, action: null, clipName: null, delta: 0 });

  const writePose = useWriteMixerPose();
  const configureSelected = useCallback(
    (action: AnimationAction) => params.configureAction(action, frameRef.current.clipName!),
    [params]
  );
  const stepMixer = useCallback(() => frameRef.current.mixer!.update(frameRef.current.delta), []);
  const moveSelectedClip = useCallback(() => {
    const { action } = frameRef.current;
    if (action && params.moveMixer) params.moveMixer(action, stepMixer);
    else stepMixer();
  }, [params, stepMixer]);
  const updateMixer = useCallback(
    (delta: number, restarts = false) => {
      frameRef.current.delta = delta;
      writePose(params.actionsRef.current, moveSelectedClip, restarts ? undefined : delta);
    },
    [params, writePose, moveSelectedClip]
  );
  const restoreMixer = useCallback(() => {
    frameRef.current.mixer!.stopAllAction();
    params.restore();
  }, [params]);

  useFrame((_, delta) => {
    const { playState, selectedClip, transportTime, mixerRef, actionsRef } = params;
    const inputsChanged = previousInputs.current !== params.mixerInputs;
    previousInputs.current = params.mixerInputs;
    const speedScale = params.speedScale ?? 1;
    // The sign rides on the action, so a pushed discrete track reads which way the clip runs.
    const timeScale = isBackward(speedScale) ? -1 : 1;
    const mixer = mixerRef.current;
    if (!mixer) return;
    // A rebuilt mixer, such as one that bound a late target, holds fresh actions at time 0 with
    // nothing configured, so it resumes from the transport as a clip switch would.
    const mixerRebuilt = prevMixerRef.current !== null && mixer !== prevMixerRef.current;
    prevMixerRef.current = mixer;
    const action = selectedClip ? (actionsRef.current.get(selectedClip) ?? null) : null;
    frameRef.current.mixer = mixer;
    frameRef.current.action = action;
    frameRef.current.clipName = selectedClip;

    // Clip switch: stop the previous action so only one drives at a time.
    const clipChanged = selectedClip !== prevClipRef.current;
    if (clipChanged) {
      const prev = prevClipRef.current ? actionsRef.current.get(prevClipRef.current) : null;
      if (prev) {
        prev.stop();
        releaseStoppedMixerOutputs(actionsRef.current);
      }
      prevClipRef.current = selectedClip;
    }
    // Reconfigure on a clip switch or a reconfigureKey change, without
    // restarting the running action.
    const reconfigureChanged = !Object.is(params.reconfigureKey, prevReconfigureKeyRef.current);
    if ((clipChanged || reconfigureChanged || mixerRebuilt) && action && selectedClip) {
      switchLoopForward(action, configureSelected);
    }
    prevReconfigureKeyRef.current = params.reconfigureKey;

    const isPlayheadSet = (params.seeks ?? 0) !== prevSeeksRef.current;
    prevSeeksRef.current = params.seeks ?? 0;
    // Restore the drawn time and pass before a pause holds the discrete key or a resume starts forward.
    const carryDrawn = mixerRebuilt && !clipChanged && !isPlayheadSet && prevStateRef.current !== 'stopped';
    if (action && carryDrawn) {
      standAt(action, drawnRef.current);
      action.setEffectiveTimeScale(timeScale);
    }
    const step = stepPlayback({
      prevState: prevStateRef.current,
      state: playState,
      // NaN differs from every time, so a paused rebuild samples its new action once.
      prevTime: mixerRebuilt ? Number.NaN : prevTimeRef.current,
      transportTime,
      liveTime: action ? clipTimeOf(action) : null,
      clipChanged,
      isPlayheadSet,
    });

    if (step.flushTime && action !== null) {
      params.reportTime(clipTimeOf(action), { immediate: true });
    }

    switch (step.command) {
      case 'ensure-playing': {
        // A call that sets the playhead starts the play from the transport's time.
        if (action && step.resume) {
          startForwardPass(action);
          if (isPlayheadSet) seekAction(action, transportTime, { timeScale });
        }
        if (action && !action.isRunning()) {
          startAction(action, { timeScale });
        }
        if (action && action.getEffectiveTimeScale() !== timeScale) action.setEffectiveTimeScale(timeScale);
        // A forward pass that starts over leaves the action running, so `startAction` never sees its reset.
        if (action) startBackwardPass(action);
        updateMixer(delta * Math.abs(speedScale), isPlayheadSet || clipChanged);
        if (action) {
          drawnRef.current = { time: clipTimeOf(action), isOnReturnPass: isOnReturnPass(action) };
          params.reportTime(drawnRef.current.time, { isOnReturnPass: drawnRef.current.isOnReturnPass });
        }
        break;
      }
      case 'seek': {
        if (action) {
          // On the pause edge the immediate report has not reached the transport yet.
          const seekTime = carryDrawn && step.flushTime ? clipTimeOf(action) : transportTime;
          seekAction(action, seekTime, { timeScale });
          updateMixer(0, true);
          drawnRef.current = { time: clipTimeOf(action), isOnReturnPass: isOnReturnPass(action) };
        }
        break;
      }
      case 'hold-paused': {
        if (action) {
          action.paused = true;
          if (inputsChanged) updateMixer(0);
        }
        break;
      }
      case 'stop-and-restore': {
        writePose(actionsRef.current, restoreMixer);
        break;
      }
      case 'none': {
        break;
      }
    }

    prevStateRef.current = playState;
    prevTimeRef.current = transportTime;
  });
}
