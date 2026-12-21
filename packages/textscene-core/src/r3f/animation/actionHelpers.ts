/**
 * Action helpers for mixer drivers. A freshly `play()`-ed action takes weight 1,
 * which over-blends an AnimationTree pose on a seek, so these re-apply `weight`
 * and `timeScale` in the same call as `play()`. They also read and reset the pass of a loop,
 * which THREE keeps to itself.
 */
import { LoopPingPong, type AnimationAction } from 'three';

interface ActionOpts {
  weight?: number;
  timeScale?: number;
}

/** A paused action can still own the properties its mixer drew. */
export function contributesToPose(action: AnimationAction): boolean {
  return action.isScheduled() && action.enabled && action.getEffectiveWeight() > 0;
}

/**
 * Start an action playing with the given opts. The defaults (weight 1,
 * timeScale 1) match the THREE.AnimationAction built-in so single-action
 * drivers can omit opts entirely.
 * @perFrame
 */
export function startAction(action: AnimationAction, opts: ActionOpts = {}): void {
  const { weight = 1, timeScale = 1 } = opts;
  action.enabled = true;
  action.paused = false;
  action.setEffectiveWeight(weight);
  action.setEffectiveTimeScale(timeScale);
  action.play();
  // THREE keeps the count at -1 on a first step back and reads -1 as a return pass (`_updateTime`).
  if (timeScale < 0) startFirstPass(action);
}

function startFirstPass(action: AnimationAction): void {
  const counted = action as unknown as CountsPasses;
  if (counted._loopCount === -1) counted._loopCount = 0;
}

/**
 * Holds a paused action at clip time `time`, on the pass it runs where neither time nor speed sign moves.
 * @perFrame
 */
export function seekAction(action: AnimationAction, time: number, opts: ActionOpts = {}): void {
  const movesPlayhead = clipTimeOf(action) !== time;
  // A turned speed stands for the return pass it replaces, so the clip keeps the way it moves.
  const turnsSpeed = (opts.timeScale ?? 1) < 0 !== action.timeScale < 0;
  if (movesPlayhead || turnsSpeed) startForwardPass(action);
  startAction(action, opts);
  action.paused = true;
  if (movesPlayhead) action.time = time;
}

/** The passes an action has finished, -1 before its first frame. THREE counts them in a private field and offers no reader. */
interface CountsPasses {
  _loopCount: number;
}

/**
 * Whether the action runs the return pass of a `LoopPingPong`. The private count, not a count
 * kept beside it: a second count drifts on any `reset` or `stop` it does not see.
 * @perFrame
 */
export function isOnReturnPass(action: AnimationAction): boolean {
  const passes = (action as unknown as CountsPasses)._loopCount;
  return action.loop === LoopPingPong && passes > 0 && (passes & 1) === 1;
}

/**
 * Whether the clip time falls as the action plays: a backwards play, or the return pass of a ping-pong.
 * @perFrame
 */
export function isMovingBack(action: AnimationAction): boolean {
  // The set `timeScale`, not the effective one: a pause zeroes that, and Godot's pause resamples nothing.
  return isOnReturnPass(action) !== action.timeScale < 0;
}

/**
 * The time the action samples its clip at, which is Godot's `current_animation_position`. On the
 * return pass of a `LoopPingPong` THREE keeps `time` running forward and mirrors it only for its
 * own interpolants (`AnimationAction._updateTime`), so `time` alone names the wrong frame there.
 * @perFrame
 */
export function clipTimeOf(action: AnimationAction): number {
  return isOnReturnPass(action) ? action.getClip().duration - action.time : action.time;
}

/**
 * Puts an action on a return pass back on a forward pass, at the clip time it stands on.
 * `AnimationPlayer::play` starts every playback forward (`animation_player.cpp:509`), and a seek
 * reads `time` as a forward time. An action on a forward pass stays as it is.
 * @perFrame
 */
export function startForwardPass(action: AnimationAction): void {
  if (isOnReturnPass(action)) restartAt(action, clipTimeOf(action));
}

/**
 * Hands the action to the loop `applyLoop` sets, forward from the clip time it stands on. The pass
 * count outlives the loop that ran it, so an odd count of `LoopRepeat` passes would read as the
 * return pass of a `LoopPingPong`.
 * @perFrame
 */
export function switchLoopForward(
  action: AnimationAction,
  applyLoop: (action: AnimationAction) => void
): void {
  startForwardPass(action);
  applyLoop(action);
  if (isOnReturnPass(action)) restartAt(action, action.time);
}

/**
 * Stands a started action on the clip time a view drew, on the pass it drew it on.
 * @perFrame
 */
export function standAt(action: AnimationAction, drawn: { time: number; isOnReturnPass: boolean }): void {
  if (!drawn.isOnReturnPass || action.loop !== LoopPingPong) {
    action.time = drawn.time;
    return;
  }
  (action as unknown as CountsPasses)._loopCount = 1;
  action.time = action.getClip().duration - drawn.time;
}

/** Forgets the passes the action has run, and stands it on `time` of its first pass. */
function restartAt(action: AnimationAction, time: number): void {
  action.reset();
  action.time = time;
}
