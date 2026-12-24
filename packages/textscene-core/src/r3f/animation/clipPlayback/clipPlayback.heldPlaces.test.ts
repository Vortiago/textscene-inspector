import { describe, expect, it } from 'vitest';
import { AnimationClip, NumberKeyframeTrack, Object3D } from 'three';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { nextWrite } from '../../writeOrder';
import { applyRelayPose, declaredPoses, publishDeclaredPose } from '../declaredPose';
import { bindClip } from '../trackTargets';
import { mixerRelayTargets } from '../mixerRelayTargets';
import type { RelayLocal } from '../../../nodes/shared/remotetransform/remoteTransforms';
import { ClipPlayback, type PlaybackFrame } from './clipPlayback';
import type { PlaybackClass } from './clipPlayhead';
import type { ProgramClip } from './blendProgram';
import { AUTHORED_X } from './clipPlayback.testkit';
import { authorPose, placeRelayed } from './movedTargets';

const only = (clip: string, options: Partial<ProgramClip> = {}): ProgramClip[] => [
  { clip, weight: 1, timeScale: 1, ...options },
];

/** Two nodes, `x` of which each player holds at the places that its clips give them. */
function shared({ isRuntime = false, declares = false, playsAs = 'AnimationPlayer' as PlaybackClass } = {}) {
  const nodes = { X: new Object3D(), Y: new Object3D() };
  for (const [name, node] of Object.entries(nodes)) {
    node.name = name;
    node.position.x = AUTHORED_X;
    if (declares)
      publishDeclaredPose(node, (object, local) => {
        object.position.x = local?.origin.x ?? AUTHORED_X;
      });
  }
  const object = new Object3D().add(...Object.values(nodes));
  type Places = Partial<Record<keyof typeof nodes, number>>;
  const player = (places: Places, other: Places = {}) => {
    const clipOf = (name: string, held: Places) =>
      bindClip(
        new AnimationClip(
          name,
          1,
          Object.entries(held).map(([node, x]) => new NumberKeyframeTrack(`${node}.position[x]`, [0], [x]))
        ),
        new Map(Object.entries(nodes))
      );
    const bind = () => ({
      clips: [clipOf('hold', places), clipOf('other', other)],
      targets: Object.keys({ ...places, ...other }).map((name) => nodes[name as keyof typeof nodes]),
      isStale: () => false,
    });
    const playback = new ClipPlayback(playsAs);
    let unbind = playback.bind({ object, bind }, () => {});
    let program = only('hold');
    let around: PlaybackFrame['around'];
    const transport = {
      playState: 'playing' as 'playing' | 'paused' | 'stopped',
      time: 0,
      seeks: 0,
      plays: 1,
      stopSeek: 0,
      playbackSpeed: 1,
      loopOverride: 'auto' as const,
      isTurned: undefined,
      isRuntime,
      reportTime: () => {},
    };
    const frame = () => playback.step({ transport, program, around }, 0.1);
    frame();
    return {
      playback,
      frame,
      /** Plays for one frame more, and is held from then on. */
      pause() {
        frame();
        transport.playState = 'paused';
        frame();
      },
      stop() {
        transport.playState = 'stopped';
        frame();
      },
      setProgram(next: ProgramClip[]) {
        program = next;
        frame();
      },
      setAround(next: PlaybackFrame['around'] = (_clip, move) => move()) {
        around = next;
        frame();
      },
      rebind() {
        unbind();
        unbind = playback.bind({ object, bind }, () => {});
        frame();
      },
    };
  };
  const at = () => [nodes.X.position.x, nodes.Y.position.x];
  const edit = (name: keyof typeof nodes, x: number) =>
    authorPose(nodes[name], () => void (nodes[name].position.x = x));
  return { nodes, player, at, edit };
}

describe('a held player whose pose is drawn again', () => {
  describe.each([
    ['on plain nodes', false],
    ['on nodes that declare a pose', true],
  ])('%s', (_what, declares) => {
    it.each(['setAround', 'rebind'] as const)('stays below a player that came later: %s', (again) => {
      const { player, at } = shared({ declares });
      const first = player({ X: 3, Y: 3 });
      const second = player({ Y: 5 });
      first.pause();
      second.pause();
      first[again]();
      expect(at()).toEqual([3, 5]);
      second.stop();
      expect(at()).toEqual([3, 3]);
    });

    it.each(['setAround', 'rebind'] as const)('stays over a player that came before: %s', (again) => {
      const { player, at } = shared({ declares });
      const second = player({ Y: 5 });
      const first = player({ X: 3, Y: 3 });
      second.pause();
      first.pause();
      first[again]();
      expect(at()).toEqual([3, 3]);
    });

    it.each(['setAround', 'rebind'] as const)('stays below a relay that came later: %s', (again) => {
      const { nodes, player, at } = shared({ declares });
      const first = player({ X: 3, Y: 3 });
      first.pause();
      const local = { ...identityTransform3D(), origin: { x: 8, y: 0, z: 0 } };
      const declared = declaredPoses.get(nodes.Y);
      if (declared) applyRelayPose(nodes.Y, declared, local, nextWrite());
      else placeRelayed(nodes.Y, local, nextWrite());
      first[again]();
      expect(at()).toEqual([3, 8]);
    });
  });

  it('keeps its place at a new speed, and takes a new one with another clip', () => {
    const { player, at } = shared();
    const first = player({ Y: 3 }, { Y: 4 });
    const second = player({ Y: 5 });
    first.pause();
    second.pause();
    first.setProgram(only('hold', { timeScale: 2 }));
    expect(at()[1]).toBe(5);
    first.setProgram(only('other'));
    expect(at()[1]).toBe(4);
  });

  it('takes a new place in a tree that goes back to a clip from before', () => {
    const { player, at } = shared({ playsAs: 'AnimationTree' });
    const first = player({ Y: 3 }, { Y: 4 });
    first.setProgram(only('other'));
    const second = player({ Y: 5 });
    first.pause();
    second.pause();
    first.setProgram(only('hold'));
    expect(at()[1]).toBe(3);
  });

  it('keeps the place that a reader of the playback writes at', () => {
    const { player } = shared();
    const { playback, pause, setAround, frame } = player({ X: 3 });
    const { place } = playback;
    const { isHeld, writtenAt } = place;
    pause();
    const held = { isHeld: place.isHeld, writtenAt: place.writtenAt };
    expect([isHeld, held.isHeld, held.writtenAt > writtenAt]).toEqual([false, true, true]);
    for (const act of [setAround, frame]) act();
    expect(place).toMatchObject(held);
  });
});

describe('a node that several held players move', () => {
  it('takes no other pose when the text changes its transform', () => {
    const { player, at, edit } = shared();
    const [first, second] = [player({ X: 3 }), player({ X: 5 })];
    second.pause();
    first.pause();
    edit('X', 9);
    for (const { frame } of [first, second]) frame();
    expect(at()[0]).toBe(3);
    for (const { stop } of [first, second]) stop();
    expect(at()[0]).toBe(9);
  });

  it('takes no other pose when the text changes another node of one of them', () => {
    const { player, at, edit } = shared();
    const [first, second] = [player({ X: 3, Y: 3 }), player({ Y: 5 })];
    first.pause();
    second.pause();
    edit('X', 9);
    for (const { frame } of [first, second]) frame();
    expect(at()).toEqual([3, 5]);
  });
});

describe('a held player in a running game', () => {
  it.each([1, 2])('leaves a node where a script puts it, with %d players on it', (count) => {
    const { nodes, player, edit } = shared({ isRuntime: true });
    const players = [3, 5].slice(0, count).map((X) => player({ X }));
    for (const { pause } of players) pause();
    edit('X', 4);
    for (const { frame, setAround } of players) {
      frame();
      setAround();
    }
    expect(nodes.X.position.x).toBe(4);
  });

  it('writes over the script once it plays on', () => {
    const { nodes, player, edit } = shared({ isRuntime: true });
    const first = player({ X: 3 });
    edit('X', 4);
    first.frame();
    expect(nodes.X.position.x).toBe(3);
  });
});

describe('a node that declares a pose, under a relay and a later sample', () => {
  it('goes to the sample once the relay of its own player ends, and not to an older one', () => {
    const { nodes, player, at } = shared({ declares: true });
    const relayTo = (x: number, writtenAt: number) =>
      applyRelayPose(
        nodes.X,
        declaredPoses.get(nodes.X)!,
        { ...identityTransform3D(), origin: { x, y: 0, z: 0 } },
        writtenAt
      );
    const older = nextWrite();
    const first = player({ X: 3 });
    let own: RelayLocal | undefined = { transform: identityTransform3D(), correction: false };
    const targets = mixerRelayTargets({ valueAt: () => own });
    const wanted = new Set(['X']);
    first.setAround((clip, move) => targets.move(clip, wanted, new Map(Object.entries(nodes)), move));
    relayTo(100, nextWrite());
    first.pause();
    expect(at()[0]).toBe(100);
    own = undefined;
    relayTo(8, older);
    expect(at()[0]).toBe(3);
  });

  it('goes back to the sample when a third player stops', () => {
    const { nodes, player, at } = shared({ declares: true });
    applyRelayPose(
      nodes.X,
      declaredPoses.get(nodes.X)!,
      { ...identityTransform3D(), origin: { x: 8, y: 0, z: 0 } },
      nextWrite()
    );
    player({ X: 3 }).pause();
    const third = player({ X: 6 });
    expect(at()[0]).toBe(6);
    third.stop();
    expect(at()[0]).toBe(3);
  });
});
