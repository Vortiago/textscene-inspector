import { describe, expect, it } from 'vitest';
import { AnimationLoopMode } from '../../../godot/scene/animation';
import type { PlaybackClass } from './clipPlayhead';
import { alone, blend, stage, type Stage, type StageOptions } from './clipPlayback.testkit';

const { NONE, LINEAR, PINGPONG } = AnimationLoopMode;

interface Transition extends StageOptions {
  event: string;
  loopMode?: number;
  given?: (at: Stage) => void;
  when: (at: Stage) => void;
  /** The x of each frame of `when`, 10 times the clip time. The authored pose is -7. */
  draws: string | { player: string; tree: string };
}

const stepsFromStart = (count: number, seconds: number) => (at: Stage) => {
  at.play();
  at.frames(count, seconds);
};
/** 1 2 3. */
const playedTo3 = stepsFromStart(3, 0.1);
/** 2 4 6 8 10 8 6, on the return pass. */
const returnedTo6 = stepsFromStart(7, 0.2);
/** 4 8 8, on the return pass. */
const returnedTo8 = stepsFromStart(3, 0.4);

const pausedAt = (frames: number) => (at: Stage) => {
  stepsFromStart(frames, 0.1)(at);
  at.pause();
  at.frames();
};

function pauseThenPlay(at: Stage): void {
  at.pause();
  at.frames();
  at.play();
  at.frames();
}

function thenPlay(at: Stage, frames = 1): void {
  at.frames();
  at.play();
  at.frames(frames);
}

function itDraws(transitions: readonly Transition[]): void {
  describe.each(['AnimationPlayer', 'AnimationTree'] as const)('%s', (playsAs: PlaybackClass) => {
    it.each(transitions)('$event', ({ loopMode = LINEAR, given, when, draws, ...options }) => {
      const at = stage(playsAs, loopMode, options);
      given?.(at);
      at.takeDrawn();
      when(at);
      const { player, tree } = typeof draws === 'string' ? { player: draws, tree: draws } : draws;
      expect(at.takeDrawn()).toBe(playsAs === 'AnimationPlayer' ? player : tree);
    });
  });
}

describe('a play and a pause', () => {
  itDraws([
    { event: 'play from stopped', when: stepsFromStart(2, 0.1), draws: '1 2' },
    { event: 'play after a pause', given: playedTo3, when: pauseThenPlay, draws: '3 4' },
    {
      event: 'play after a pause on the return pass',
      loopMode: PINGPONG,
      given: returnedTo6,
      when: pauseThenPlay,
      draws: { player: '6 7', tree: '6 5' },
    },
    {
      event: 'play after a pause of a ping-pong clip that turned at a negative speed',
      loopMode: PINGPONG,
      speed: -1,
      given: stepsFromStart(3, 0.2),
      when: pauseThenPlay,
      draws: { player: '6 5', tree: '6 7' },
    },
    {
      event: 'pause while stopped, then play',
      given: (at) => {
        at.stop();
        at.frames();
      },
      when: pauseThenPlay,
      draws: '-7 1',
    },
    {
      event: 'pause and play in one frame',
      loopMode: PINGPONG,
      given: returnedTo8,
      when: (at) => {
        at.pause();
        at.play();
        at.frames();
      },
      draws: { player: '9', tree: '7' },
    },
  ]);
});

describe('a seek', () => {
  itDraws([
    {
      event: 'while paused',
      given: pausedAt(1),
      when: (at) => {
        at.seek(0.6);
        at.frames();
      },
      draws: '6',
    },
    {
      event: 'while paused on the return pass, then play',
      loopMode: PINGPONG,
      given: (at) => {
        returnedTo6(at);
        at.pause();
        at.frames();
      },
      when: (at) => {
        at.seek(0.3);
        thenPlay(at);
      },
      draws: { player: '3 4', tree: '3 2' },
    },
    {
      event: 'while playing',
      given: stepsFromStart(2, 0.1),
      when: (at) => {
        at.seek(0.7);
        at.frames();
      },
      draws: { player: '8', tree: '7' },
    },
    {
      event: 'while playing on the return pass',
      loopMode: PINGPONG,
      given: returnedTo6,
      when: (at) => {
        at.seek(0.5);
        at.frames();
      },
      draws: { player: '4', tree: '5' },
    },
    {
      event: 'and a pause in one frame',
      given: stepsFromStart(2, 0.1),
      when: (at) => {
        at.seek(0.7);
        at.pause();
        at.frames();
      },
      draws: '7',
    },
    {
      event: 'and a play in one frame, from a pause',
      given: pausedAt(1),
      when: (at) => {
        at.seek(0.7);
        at.play();
        at.frames();
      },
      draws: '8',
    },
    {
      event: 'and a play in one frame, from stopped',
      when: (at) => {
        at.seek(0.5);
        at.play();
        at.frames();
      },
      draws: '6',
    },
    {
      event: 'while stopped, then play',
      when: (at) => {
        at.seek(0.5);
        thenPlay(at);
      },
      draws: '-7 6',
    },
    {
      event: 'while stopped, and a pause in one frame, then play',
      when: (at) => {
        at.seek(0.6);
        at.pause();
        thenPlay(at);
      },
      draws: '6 7',
    },
    {
      event: 'past the end of a ping-pong clip that plays',
      loopMode: PINGPONG,
      given: stepsFromStart(1, 0.1),
      when: (at) => {
        at.seek(1.4);
        at.frames(2);
      },
      draws: { player: '5 6', tree: '6 5' },
    },
    {
      event: 'past the end of a ping-pong clip that is paused, then play',
      loopMode: PINGPONG,
      given: pausedAt(1),
      when: (at) => {
        at.seek(1.4);
        thenPlay(at);
      },
      draws: { player: '6 7', tree: '6 5' },
    },
    {
      event: 'to the end of a linear clip that is paused, then play',
      given: pausedAt(1),
      when: (at) => {
        at.seek(1);
        thenPlay(at);
      },
      draws: '10 1',
    },
    {
      event: 'to the end of a ping-pong clip that is paused, then play',
      loopMode: PINGPONG,
      given: pausedAt(1),
      when: (at) => {
        at.seek(1);
        thenPlay(at);
      },
      draws: { player: '10 1', tree: '10 9' },
    },
    ...(
      [
        ['a clip that does not loop', NONE, { player: '10 0 0', tree: '10 9 8' }],
        ['a ping-pong clip', PINGPONG, { player: '10 1 2', tree: '10 9 8' }],
        ['a linear clip', LINEAR, '10 9 8'],
      ] as const
    ).map(([what, loopMode, draws]) => ({
      event: `to the end of ${what} at a negative speed, then play`,
      loopMode,
      speed: -1,
      given: pausedAt(1),
      when: (at: Stage) => {
        at.seek(1);
        thenPlay(at, 2);
      },
      draws,
    })),
    {
      event: 'back from the end of a clip that does not loop',
      loopMode: NONE,
      given: stepsFromStart(2, 0.6),
      when: (at) => {
        at.seek(0.5);
        at.frames(2);
      },
      draws: { player: '6 7', tree: '5 6' },
    },
  ]);

  it('folds past the end of a shorter clip of a blend', () => {
    const at = stage('AnimationTree', LINEAR, {
      program: blend(0.5),
      lengths: { back: 0.6 },
    });
    pausedAt(1)(at);
    at.takeDrawn();
    at.seek(0.9);
    thenPlay(at);
    expect(at.takeDrawn()).toBe('3 -2');
  });
});

describe('a stop', () => {
  itDraws([
    {
      event: 'draws the authored pose',
      given: stepsFromStart(1, 0.1),
      when: (at) => {
        at.stop();
        at.frames();
      },
      draws: '-7',
    },
    {
      event: 'then play',
      given: playedTo3,
      when: (at) => {
        at.stop();
        thenPlay(at);
      },
      draws: '-7 1',
    },
    {
      event: 'and a play in one frame',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.play();
        at.frames();
      },
      draws: '1',
    },
    {
      event: 'a seek and a play in one frame',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.seek(0.5);
        at.play();
        at.frames();
      },
      draws: '6',
    },
    {
      event: 'and a play in one frame, for a clip that left the blend',
      program: blend(0.5),
      given: playedTo3,
      when: (at) => {
        at.setProgram(alone('slide'));
        at.frames();
        at.stop();
        at.play();
        at.frames();
        at.setProgram(alone('back'));
        at.frames();
      },
      draws: '4 1 -1',
    },
    {
      event: 'then a pause, then play',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.frames();
        at.pause();
        thenPlay(at);
      },
      draws: '-7 -7 1',
    },
    {
      event: 'and a pause in one frame, then play',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.pause();
        thenPlay(at);
      },
      draws: '-7 1',
    },
    {
      event: ', a seek to the start and a pause in one frame',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.seek(0);
        at.pause();
        at.frames();
      },
      draws: '0',
    },
    {
      event: 'and a seek, then a pause',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.seek(0.5);
        at.frames();
        at.pause();
        at.frames();
      },
      draws: '-7 5',
    },
    {
      event: 'by a transport that leaves and comes back stopped, then play',
      given: playedTo3,
      when: (at) => {
        at.setDriven(false);
        at.frames();
        at.setDriven(true);
        at.stop();
        thenPlay(at);
      },
      draws: '-7 -7 1',
    },
  ]);
});

describe('another clip', () => {
  itDraws([
    {
      event: 'while stopped, then a pause',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.frames();
        at.select('back');
        at.frames();
        at.pause();
        at.frames();
      },
      draws: '-7 -7 0',
    },
    {
      event: 'while playing',
      given: playedTo3,
      when: (at) => {
        at.select('back');
        at.frames();
      },
      draws: { player: '-1', tree: '0' },
    },
    {
      event: 'while paused',
      given: pausedAt(3),
      when: (at) => {
        at.select('back');
        at.frames();
      },
      draws: '0',
    },
    {
      event: 'for a frame on the return pass, then the first one again',
      loopMode: PINGPONG,
      given: returnedTo8,
      when: (at) => {
        at.select('back');
        at.frames();
        at.select('slide');
        at.frames(2);
      },
      draws: { player: '-1 1 2', tree: '0 0 1' },
    },
  ]);
});

function inactiveFor(at: Stage, call: () => void = () => {}): void {
  at.setActive(false);
  call();
  at.frames();
  at.setActive(true);
}

describe('an inactive time', () => {
  itDraws([
    {
      event: 'that ends while paused, then play',
      given: playedTo3,
      when: (at) => {
        inactiveFor(at, at.pause);
        thenPlay(at, 2);
      },
      draws: { player: '3 3 4 5', tree: '3 3 1 2' },
    },
    {
      event: 'of a paused clip, then play',
      given: pausedAt(3),
      when: (at) => {
        inactiveFor(at);
        thenPlay(at, 2);
      },
      draws: { player: '3 3 4 5', tree: '3 3 1 2' },
    },
    {
      event: 'that ends while paused, a seek, then play',
      given: playedTo3,
      when: (at) => {
        inactiveFor(at, at.pause);
        at.frames();
        at.seek(0.5);
        thenPlay(at);
      },
      draws: '3 3 5 6',
    },
    {
      event: 'with a stop and a play in one frame',
      given: playedTo3,
      when: (at) => {
        inactiveFor(at, () => {
          at.stop();
          at.play();
        });
        at.frames();
      },
      draws: '-7 1',
    },
  ]);
});

describe('a loop override', () => {
  itDraws([
    {
      event: 'to Loop, of a clip that does not loop',
      loopMode: NONE,
      given: stepsFromStart(2, 0.4),
      when: (at) => {
        at.override('loop');
        at.frames(1, 0.4);
      },
      draws: '2',
    },
    {
      event: 'to Loop on the return pass',
      loopMode: PINGPONG,
      given: returnedTo8,
      when: (at) => {
        at.override('loop');
        at.frames();
      },
      draws: '9',
    },
    {
      event: 'to Loop and a rebind in one frame, on the return pass',
      loopMode: PINGPONG,
      given: returnedTo8,
      when: (at) => {
        at.override('loop');
        at.rebind();
        at.frames();
      },
      draws: '9',
    },
    {
      event: 'to Loop and back to Auto, at a negative speed',
      loopMode: PINGPONG,
      speed: -1,
      given: playedTo3,
      when: (at) => {
        at.override('loop');
        at.frames();
        at.override('auto');
        at.frames(3);
      },
      draws: '2 1 0 1',
    },
  ]);
});

describe('a rebind', () => {
  itDraws([
    {
      event: 'while playing on the return pass',
      loopMode: PINGPONG,
      given: returnedTo8,
      when: (at) => {
        at.rebind();
        at.frames();
      },
      draws: '7',
    },
    {
      event: 'while paused on the return pass',
      loopMode: PINGPONG,
      given: returnedTo8,
      when: (at) => {
        at.pause();
        at.frames();
        at.rebind();
        at.frames();
      },
      draws: '8 8',
    },
    {
      event: 'and a pause in one frame',
      given: playedTo3,
      when: (at) => {
        at.pause();
        at.rebind();
        at.frames();
      },
      draws: '3',
    },
    {
      event: 'and a seek in one frame',
      given: playedTo3,
      when: (at) => {
        at.seek(0.7);
        at.rebind();
        at.frames();
      },
      draws: { player: '8', tree: '7' },
    },
    {
      event: 'and a stop in one frame, then play',
      given: playedTo3,
      when: (at) => {
        at.stop();
        at.rebind();
        thenPlay(at);
      },
      draws: '-7 1',
    },
    {
      event: 'without the clip that plays, then with it',
      given: playedTo3,
      when: (at) => {
        at.rebind('back');
        at.frames(2);
        at.rebind();
        at.frames();
      },
      draws: '-7 -7 4',
    },
  ]);

  it('without one clip of a blend, then with it', () => {
    const at = stage('AnimationTree', LINEAR, {
      program: blend(0.5),
      lengths: { back: 0.6 },
    });
    playedTo3(at);
    at.takeDrawn();
    at.rebind('slide');
    at.frames(2);
    at.rebind();
    at.frames();
    expect(at.takeDrawn()).toBe('-1.5 -1 1');
  });
});

describe('a speed and an end', () => {
  const twoSteps = stepsFromStart(2, 0.1);
  itDraws([
    { event: 'speed 0', speed: 0, when: twoSteps, draws: '0 0' },
    { event: 'speed -1 of a linear clip', speed: -1, when: twoSteps, draws: '9 8' },
    {
      event: 'speed -1 of a clip that does not loop',
      loopMode: NONE,
      speed: -1,
      when: twoSteps,
      draws: '0 0',
    },
    { event: 'speed -1 of a ping-pong clip', loopMode: PINGPONG, speed: -1, when: twoSteps, draws: '1 2' },
    {
      event: 'the end of a clip that does not loop',
      loopMode: NONE,
      when: stepsFromStart(3, 0.6),
      draws: '6 10 10',
    },
    {
      event: 'a pause and a play at the end of a clip that does not loop',
      loopMode: NONE,
      given: stepsFromStart(2, 0.6),
      when: pauseThenPlay,
      draws: { player: '10 1', tree: '10 10' },
    },
    {
      event: 'a step over both ends of a ping-pong clip',
      loopMode: PINGPONG,
      when: (at) => {
        at.play();
        at.frames(1, 2.3);
        at.frames();
      },
      draws: '3 2',
    },
    {
      event: 'steps that land on the ends of a ping-pong clip',
      loopMode: PINGPONG,
      when: stepsFromStart(4, 0.5),
      draws: '5 10 5 0',
    },
  ]);
});
