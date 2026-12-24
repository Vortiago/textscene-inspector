import { describe, expect, it } from 'vitest';
import { AnimationLoopMode } from '../../../godot/scene/animation';
import type { PlaybackClass } from './clipPlayhead';
import { alone, AUTHORED_X, blend, stage, type Stage } from './clipPlayback.testkit';

const { NONE, LINEAR, PINGPONG } = AnimationLoopMode;
const PLAYER = 'AnimationPlayer';
const TREE = 'AnimationTree';

/** Godot stores a length as a float32. */
const MEASURED = { slide: Math.fround(0.72), back: Math.fround(0.43) };

/** The clip time, then "b" for a playhead that moves back, and "-" for a clip outside the blend. */
function shown(at: Stage, clip: string): string {
  const playhead = at.playback.playheadOf(clip);
  if (!playhead) return '-';
  return `${Number(playhead.time.toFixed(2)) + 0}${playhead.isMovingBack ? 'b' : ''}`;
}

function step(at: Stage, count = 1, seconds = 0.1, clips = ['slide']): string {
  const times: string[] = [];
  for (let i = 0; i < count; i++) {
    at.frames(1, seconds);
    times.push(clips.map((clip) => shown(at, clip)).join('/'));
  }
  return times.join(' ');
}

const stepBoth = (at: Stage, count = 1) => step(at, count, 0.1, ['slide', 'back']);

/** `AnimationPlayer.play`, as the transport of a running game sends it. */
function callPlay(at: Stage): void {
  at.seek(at.playback.playheadOf('slide')?.time ?? 0);
  at.transport.isTurned = false;
  at.transport.playState = 'playing';
}

function callSeek(at: Stage, time: number): void {
  at.transport.isTurned = undefined;
  at.seek(time);
}

/** A clip of 0.72 s that has played `count` steps of 0.1. */
function played(playsAs: PlaybackClass, loopMode: number, count: number): Stage {
  const at = stage(playsAs, loopMode, { lengths: MEASURED });
  at.play();
  if (count > 0) at.frames(count);
  return at;
}

/** A Blend2 of 'slide' and 'back' that has played `count` steps of 0.1. */
function blended(loopModes: number | Record<string, number>, amount: number, count: number): Stage {
  const at = stage(TREE, loopModes, { lengths: MEASURED, program: blend(amount) });
  at.play();
  if (count > 0) at.frames(count);
  return at;
}

const LINEAR_START = '0.1 0.2 0.3 0.4 0.5 0.6 0.7';
const RETURN_PASS = '0.64b 0.54b 0.44b 0.34b 0.24b 0.14b 0.04b 0.06';

describe.each([PLAYER, TREE] as const)('%s, against the clip times of Godot 4.6.3', (playsAs) => {
  it.each([
    ['no loop', NONE, `${LINEAR_START} 0.72 0.72`],
    ['a linear loop', LINEAR, `${LINEAR_START} 0.08`],
    ['a ping-pong loop', PINGPONG, `${LINEAR_START} ${RETURN_PASS}`],
  ])('plays %s', (_what, loopMode, times) => {
    expect(step(played(playsAs, loopMode, 0), times.split(' ').length)).toBe(times);
  });

  it.each([
    ['a linear loop', LINEAR, '0.25 0.5 0.75 0 0.25'],
    ['a ping-pong loop', PINGPONG, '0.25 0.5 0.75 1 0.75b 0.5b 0.25b 0b 0.25'],
  ])('lands on the end of %s', (_what, loopMode, times) => {
    const at = stage(playsAs, loopMode);
    at.play();
    expect(step(at, times.split(' ').length, 0.25)).toBe(times);
  });

  it.each([
    ['no loop', NONE, '0.72 0.72 0.72'],
    ['a linear loop', LINEAR, '0.16 0.26 0.36'],
    ['a ping-pong loop', PINGPONG, '0.16b 0.06b 0.04'],
  ])('takes a step longer than the clip: %s', (_what, loopMode, times) => {
    const at = played(playsAs, loopMode, 1);
    expect(`${step(at, 1, 1.5)} ${step(at, 2)}`).toBe(times);
  });

  it('turns once in a step that crosses both ends', () => {
    const at = stage(playsAs, PINGPONG);
    at.play();
    expect(`${step(at)} ${step(at, 1, 2.3)} ${step(at)}`).toBe('0.1 0.4b 0.3b');
  });

  it.each([
    ['no loop', NONE, '0b 0b'],
    ['a linear loop', LINEAR, '0.62b 0.52b'],
    ['a ping-pong loop', PINGPONG, `${LINEAR_START} 0.64b 0.54b`],
  ])('plays backwards from the start: %s', (_what, loopMode, times) => {
    const at = stage(playsAs, loopMode, { lengths: MEASURED, speed: -1 });
    at.play();
    expect(step(at, times.split(' ').length)).toBe(times);
  });
});

describe('a player, against Godot 4.6.3', () => {
  it.each([
    ['a pause', (at: Stage) => at.pause()],
    ['no other call', () => {}],
  ])('starts again on a play at the end after %s', (_what, call) => {
    const at = played(PLAYER, NONE, 8);
    call(at);
    at.play();
    expect(step(at, 2)).toBe('0.1 0.2');
  });

  it('adds the step to a seek', () => {
    const at = played(PLAYER, NONE, 2);
    callSeek(at, 0.5);
    expect(step(at)).toBe('0.6');
  });

  it('keeps its pass on a seek', () => {
    const at = played(PLAYER, PINGPONG, 9);
    callSeek(at, 0.4);
    expect(step(at, 2)).toBe('0.3b 0.2b');
  });

  it.each([
    ['no loop', NONE, '0.72 0.72'],
    ['a linear loop', LINEAR, '0.38 0.48'],
    ['a ping-pong loop, with no turn', PINGPONG, '0.34 0.44'],
  ])('folds a seek past the end: %s', (_what, loopMode, times) => {
    const at = played(PLAYER, loopMode, 2);
    callSeek(at, 1);
    expect(step(at, 2)).toBe(times);
  });

  it('plays forward over the end after a pause on the return pass', () => {
    const at = played(PLAYER, PINGPONG, 8);
    at.pause();
    at.frames();
    callPlay(at);
    expect(step(at, 2)).toBe('0.7b 0.6b');
  });

  it('plays forward from a seek of a pause on the return pass', () => {
    const at = played(PLAYER, PINGPONG, 8);
    at.pause();
    at.frames();
    callSeek(at, 0.3);
    at.frames();
    callPlay(at);
    expect(step(at, 2)).toBe('0.4 0.5');
  });

  it('forgets the clip that another one replaces', () => {
    const at = played(PLAYER, PINGPONG, 9);
    at.setProgram(alone('back'));
    expect(step(at, 2, 0.1, ['back'])).toBe('0.1 0.2');
    at.setProgram(alone('slide'));
    expect(step(at, 2)).toBe('0.1 0.2');
  });

  it('holds its pose and its position while it is inactive, and goes on from there', () => {
    const at = played(PLAYER, LINEAR, 4);
    const drawnX = at.body.position.x;
    at.setActive(false);
    expect(step(at, 2)).toBe('0.4 0.4');
    expect(at.body.position.x).toBe(drawnX);
    at.setActive(true);
    expect(step(at)).toBe('0.5');
  });

  it('draws the pose it holds on a new binding while it is inactive', () => {
    const at = played(PLAYER, LINEAR, 4);
    const drawnX = at.body.position.x;
    at.setActive(false);
    at.rebind();
    expect(at.body.position.x).toBe(AUTHORED_X);
    expect(step(at, 2)).toBe('0.4 0.4');
    expect(at.body.position.x).toBeCloseTo(drawnX);
  });

  it('refuses a seek while it is inactive', () => {
    const at = played(PLAYER, LINEAR, 4);
    at.setActive(false);
    callSeek(at, 0.6);
    expect(step(at)).toBe('0.4');
    at.setActive(true);
    expect(step(at)).toBe('0.5');
  });

  it('keeps a call of a running game waiting while it is inactive', () => {
    const at = played(PLAYER, LINEAR, 4);
    at.transport.isRuntime = true;
    at.setActive(false);
    callSeek(at, 0.6);
    expect(step(at)).toBe('0.4');
    at.setActive(true);
    expect(step(at)).toBe('0.7');
  });

  it('draws nothing for a play while it is inactive, and plays from the start once it is active', () => {
    const at = stage(PLAYER, LINEAR, { lengths: MEASURED });
    at.setActive(false);
    callPlay(at);
    expect(step(at)).toBe('-');
    expect(at.body.position.x).toBe(AUTHORED_X);
    at.setActive(true);
    expect(step(at)).toBe('0.1');
  });
});

describe('a tree, against Godot 4.6.3', () => {
  it('holds its pose while it is inactive, and starts again once it is active', () => {
    const at = played(TREE, LINEAR, 4);
    const drawnX = at.body.position.x;
    at.setActive(false);
    expect(step(at, 2)).toBe('0.4 0.4');
    expect(at.body.position.x).toBe(drawnX);
    at.setActive(true);
    expect(step(at, 2)).toBe('0.1 0.2');
  });

  it('keeps a seek waiting while it is inactive, as the seek request of its tree waits', () => {
    const at = played(TREE, LINEAR, 4);
    at.setActive(false);
    callSeek(at, 0.6);
    expect(step(at)).toBe('0.4');
    at.setActive(true);
    expect(step(at, 2)).toBe('0.6 0.7');
  });

  it('holds a paused pose through an inactive time', () => {
    const at = played(TREE, LINEAR, 4);
    at.pause();
    at.setActive(false);
    step(at);
    at.setActive(true);
    expect(step(at, 2)).toBe('0.4 0.4');
  });

  it('lands on a seek', () => {
    const at = played(TREE, NONE, 2);
    callSeek(at, 0.5);
    expect(step(at, 2)).toBe('0.5 0.6');
  });

  it('keeps its pass on a seek', () => {
    const at = played(TREE, PINGPONG, 9);
    callSeek(at, 0.4);
    expect(step(at, 3)).toBe('0.4b 0.3b 0.2b');
  });

  it.each([
    ['no loop', NONE, '0.72 0.72'],
    ['a linear loop', LINEAR, '0.28 0.38'],
    ['a ping-pong loop, which it turns', PINGPONG, '0.44b 0.34b'],
  ])('folds a seek past the end: %s', (_what, loopMode, times) => {
    const at = played(TREE, loopMode, 2);
    callSeek(at, 1);
    expect(step(at, 2)).toBe(times);
  });

  it('goes on back once its TimeScale leaves 0', () => {
    const at = played(TREE, PINGPONG, 9);
    at.setProgram(alone('slide', 0));
    expect(step(at)).toMatch(/^0\.54/);
    at.setProgram(alone('slide', 1));
    expect(step(at, 2)).toBe('0.44b 0.34b');
  });

  it('goes on back from a seek while its TimeScale is 0', () => {
    const at = played(TREE, PINGPONG, 9);
    at.setProgram(alone('slide', 0));
    callSeek(at, 0.4);
    expect(step(at)).toMatch(/^0\.4/);
    at.setProgram(alone('slide', 1));
    expect(step(at, 2)).toBe('0.3b 0.2b');
  });
});

describe('a blend of 0.72 s and 0.43 s, against Godot 4.6.3', () => {
  it.each([
    ['linear loops', LINEAR, '0.4/0.4 0.5/0.07 0.6/0.17 0.7/0.27 0.08/0.37'],
    ['ping-pong loops', PINGPONG, '0.4/0.4 0.5/0.36b 0.6/0.26b 0.7/0.16b 0.64b/0.06b 0.54b/0.04'],
    [
      'a ping-pong loop and no loop',
      { slide: PINGPONG, back: NONE },
      '0.4/0.4 0.5/0.43 0.6/0.43 0.7/0.43 0.64b/0.43',
    ],
  ])('plays %s', (_what, loopModes, times) => {
    expect(stepBoth(blended(loopModes, 0.25, 3), times.split(' ').length)).toBe(times);
  });

  it.each([
    ['no loops', NONE, '0.6/0.43'],
    ['linear loops', LINEAR, '0.6/0.17 0.7/0.27'],
    ['ping-pong loops', PINGPONG, '0.6/0.26b 0.7/0.16b'],
  ])('folds a seek past the shorter clip: %s', (_what, loopMode, times) => {
    const at = blended(loopMode, 0.25, 1);
    callSeek(at, 0.6);
    expect(stepBoth(at, times.split(' ').length)).toBe(times);
  });

  it('keeps the time of a clip while its weight is 0', () => {
    const at = blended(LINEAR, 0, 2);
    expect(stepBoth(at)).toBe('0.3/-');
    at.setProgram(blend(1));
    expect(stepBoth(at, 3)).toBe('-/0.1 -/0.2 -/0.3');
    at.setProgram(blend(0.5));
    expect(stepBoth(at, 2)).toBe('0.4/0.4 0.5/0.07');
  });
});
