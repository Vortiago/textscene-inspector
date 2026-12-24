import { describe, expect, it, vi } from 'vitest';
import { Object3D } from 'three';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { flushedAt, nextWrite } from '../../writeOrder';
import { authorPose, MovedTargets, placeRelayed, releaseRelayed } from './movedTargets';

const AUTHORED = 1;

function bodies(count: number) {
  return Array.from({ length: count }, () => {
    const body = new Object3D();
    body.position.x = AUTHORED;
    return body;
  });
}

describe('MovedTargets', () => {
  it('can be written over while another one holds one of its objects', () => {
    const [left, middle, right] = bodies(3);
    const first = new MovedTargets([left!, middle!], vi.fn());
    expect(first.isWrittenOver).toBe(false);
    const second = new MovedTargets([middle!, right!], vi.fn());
    expect([first.isWrittenOver, second.isWrittenOver]).toEqual([true, true]);
    second.release();
    expect([first.isWrittenOver, second.isWrittenOver]).toEqual([false, false]);
  });

  it('is not written over by one that holds other objects, or for an object that it names twice', () => {
    const [left, right] = bodies(2);
    const first = new MovedTargets([left!, left!], vi.fn());
    const second = new MovedTargets([right!], vi.fn());
    expect([first.isWrittenOver, second.isWrittenOver]).toEqual([false, false]);
  });

  it('asks only the others that have sampled to show it again, in the order of their samples', () => {
    const [body] = bodies(1);
    const shown: string[] = [];
    const [own, first, last] = ['own', 'first', 'last', 'none'].map(
      (name) => new MovedTargets([body!], () => shown.push(name))
    );
    for (const targets of [first!, own!, last!, first!]) targets.noteSample(nextWrite());
    own!.showOthers();
    expect(shown).toEqual(['last', 'first']);
  });

  it('names its own objects to the others, and to no one else', () => {
    const [left, middle, right] = bodies(3);
    const [asked, askedOfOwn, askedOfStranger] = [vi.fn(), vi.fn(), vi.fn()];
    const own = new MovedTargets([left!, middle!], askedOfOwn);
    const other = new MovedTargets([middle!, right!], asked);
    const stranger = new MovedTargets([right!], askedOfStranger);
    for (const targets of [other, stranger, own]) targets.noteSample(nextWrite());
    own.showOthers();
    expect(asked.mock.calls).toEqual([[new Set([left!, middle!])]]);
    expect([askedOfOwn, askedOfStranger].map((show) => show.mock.calls)).toEqual([[], []]);
  });

  it('restores only the objects that a clip names by uuid or by name', () => {
    const [left, middle, right] = bodies(3);
    middle!.name = 'Middle';
    const targets = new MovedTargets([left!, middle!, right!], vi.fn());
    for (const body of [left!, middle!, right!]) body.position.x = 9;
    targets.restoreNamed(new Set([left!.uuid, 'Middle']));
    expect([left!, middle!, right!].map(({ position }) => position.x)).toEqual([AUTHORED, AUTHORED, 9]);
  });

  it('restores the pose from before the first holder, for one that came after a move', () => {
    const [body] = bodies(1);
    const first = new MovedTargets([body!], vi.fn());
    body!.position.x = 9;
    const second = new MovedTargets([body!], vi.fn());
    first.release();
    second.restore();
    expect(body!.position.x).toBe(AUTHORED);
  });

  it('takes the pose anew once the last holder has left', () => {
    const [body] = bodies(1);
    new MovedTargets([body!], vi.fn()).release();
    body!.position.x = 4;
    const next = new MovedTargets([body!], vi.fn());
    body!.position.x = 9;
    next.restore();
    expect(body!.position.x).toBe(4);
  });

  it('restores in the Euler order that a later bind turned the object to', () => {
    const [body] = bodies(1);
    body!.rotation.set(0.3, 0.2, 0.1, 'XYZ');
    const authored = body!.quaternion.clone();
    const first = new MovedTargets([body!], vi.fn());
    body!.rotation.reorder('YXZ');
    new MovedTargets([body!], vi.fn());
    body!.rotation.set(0, 0, 0);
    first.restore();
    expect(body!.rotation.order).toBe('YXZ');
    expect(body!.quaternion.angleTo(authored)).toBeCloseTo(0);
  });
});

describe('authorPose', () => {
  const placeAt = (body: Object3D, x: number) => authorPose(body, () => void (body.position.x = x));

  it('gives a holder the pose that it restores from then on', () => {
    const [body] = bodies(1);
    const targets = new MovedTargets([body!], vi.fn());
    placeAt(body!, 4);
    expect(body!.position.x).toBe(4);
    body!.position.x = 9;
    targets.restore();
    expect(body!.position.x).toBe(4);
  });

  it('gives it to each holder of the object', () => {
    const [body] = bodies(1);
    const [first, second] = [new MovedTargets([body!], vi.fn()), new MovedTargets([body!], vi.fn())];
    placeAt(body!, 4);
    first.release();
    body!.position.x = 9;
    second.restore();
    expect(body!.position.x).toBe(4);
  });

  it('tells only the holders of the object that it wrote over their sample', () => {
    const [left, right] = bodies(2);
    const holders = [left!, right!].map((body) => new MovedTargets([body], vi.fn()));
    placeAt(right!, 4);
    expect(holders.map(({ isOverwritten }) => isOverwritten)).toEqual([false, true]);
  });

  it('leaves the pose of a holder where the authored one did not change', () => {
    const [body] = bodies(1);
    const targets = new MovedTargets([body!], vi.fn());
    body!.rotation.set(0.3, 0.2, 0.1);
    placeAt(body!, 4);
    body!.rotation.reorder('YXZ');
    body!.position.x = 9;
    placeAt(body!, 4);
    expect([body!.position.x, targets.isOverwritten]).toEqual([9, true]);
    targets.noteSample(nextWrite());
    placeAt(body!, 4);
    expect([body!.position.x, targets.isOverwritten]).toEqual([9, false]);
  });

  it('knows the pose that it had by a rotation that a file rounded', () => {
    const [body] = bodies(1);
    const turn = () => void body!.quaternion.set(0.7071067, 0, 0, 0.7071067);
    turn();
    const targets = new MovedTargets([body!], vi.fn());
    body!.position.x = 9;
    authorPose(body!, () => {
      body!.position.x = AUTHORED;
      turn();
    });
    expect([body!.position.x, targets.isOverwritten]).toEqual([9, false]);
  });

  it('writes the pose on an object that no holder moves, also the one that it had', () => {
    const [body] = bodies(1);
    new MovedTargets([body!], vi.fn()).release();
    body!.position.x = 9;
    placeAt(body!, AUTHORED);
    expect(body!.position.x).toBe(AUTHORED);
  });
});

describe('a relay on an object that declares no pose', () => {
  const localAt = (x: number) => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });

  /** A holder that keeps the body at `x`, except below a relay. */
  function holderAt(body: Object3D, x: number): MovedTargets {
    const targets: MovedTargets = new MovedTargets([body], () => {
      if (targets.shows(body)) body.position.x = x;
    });
    return targets;
  }

  function sample(targets: MovedTargets): void {
    targets.noteSample(nextWrite());
    targets.showAgain(new Set());
  }

  describe('placeRelayed', () => {
    it('places the object, and again at each new local', () => {
      const [body] = bodies(1);
      placeRelayed(body!, localAt(8), nextWrite());
      expect(body!.position.x).toBe(8);
      placeRelayed(body!, localAt(9), nextWrite());
      expect(body!.position.x).toBe(9);
    });

    it('keeps the Euler order that a rotation clip needs', () => {
      const [body] = bodies(1);
      body!.rotation.reorder('YXZ');
      placeRelayed(body!, localAt(8), nextWrite());
      expect(body!.rotation.order).toBe('YXZ');
    });

    it('covers the samples from before it alone', () => {
      const [body] = bodies(1);
      const targets = holderAt(body!, 3);
      sample(targets);
      placeRelayed(body!, localAt(8), nextWrite());
      expect([targets.shows(body!), targets.isWrittenOver, targets.isOverwritten]).toEqual([
        false,
        true,
        false,
      ]);
      sample(targets);
      expect([targets.shows(body!), targets.isWrittenOver, body!.position.x]).toEqual([true, false, 3]);
    });

    it('goes below each sample that came after its driver wrote', () => {
      const [body] = bodies(1);
      const [early, late] = [holderAt(body!, 3), holderAt(body!, 5)];
      sample(early);
      const writtenAt = nextWrite();
      sample(late);
      placeRelayed(body!, localAt(8), writtenAt);
      expect(body!.position.x).toBe(5);
      late.release();
      placeRelayed(body!, localAt(8), writtenAt);
      expect(body!.position.x).toBe(8);
    });

    it('stays over a later sample of its frame, and goes below the next one', () => {
      const [body] = bodies(1);
      const targets = holderAt(body!, 3);
      const relayPlace = flushedAt(nextWrite());
      placeRelayed(body!, localAt(8), relayPlace);
      body!.position.x = 3;
      targets.noteSample(nextWrite());
      expect([body!.position.x, targets.isWrittenOver]).toEqual([8, true]);
      body!.position.x = 3;
      targets.noteSample(relayPlace + 1);
      expect([body!.position.x, targets.isWrittenOver]).toEqual([3, false]);
    });

    it('stays over the sample that its own driver holds back, whichever came last', () => {
      const [body] = bodies(1);
      const relay = { isHeld: true };
      const targets = holderAt(body!, 3);
      const writtenAt = nextWrite();
      targets.noteSample(nextWrite(), () => relay.isHeld);
      placeRelayed(body!, localAt(8), writtenAt);
      expect([body!.position.x, targets.isWrittenOver]).toEqual([8, false]);
      relay.isHeld = false;
      releaseRelayed(body!, localAt(2));
      expect(body!.position.x).toBe(3);
    });

    it('is no other writer for its own driver after a redraw', () => {
      const [body] = bodies(1);
      const targets = holderAt(body!, 3);
      const writtenAt = nextWrite();
      targets.noteSample(writtenAt, () => true);
      placeRelayed(body!, localAt(8), flushedAt(writtenAt));
      targets.redraw(() => void (body!.position.x = 3));
      expect([body!.position.x, targets.isWrittenOver]).toEqual([8, false]);
    });

    it('stays over a restore of all objects and of the named ones', () => {
      const [body] = bodies(1);
      const targets = holderAt(body!, 3);
      placeRelayed(body!, localAt(8), nextWrite());
      body!.position.x = 9;
      targets.restore();
      expect(body!.position.x).toBe(8);
      body!.position.x = 9;
      targets.restoreNamed(new Set([body!.uuid]));
      expect(body!.position.x).toBe(8);
    });

    it('is no authored pose for a holder that joins, first or after another one', () => {
      const [body] = bodies(1);
      placeRelayed(body!, localAt(8), nextWrite());
      holderAt(body!, 3).release();
      const next = holderAt(body!, 5);
      releaseRelayed(body!, localAt(4));
      next.restore();
      expect(body!.position.x).toBe(AUTHORED);
    });
  });

  describe('releaseRelayed', () => {
    it('shows the local that the object goes back to', () => {
      const [body] = bodies(1);
      placeRelayed(body!, localAt(8), nextWrite());
      releaseRelayed(body!, localAt(2));
      expect(body!.position.x).toBe(2);
    });

    it('goes back to the identity where the text has no transform', () => {
      const [body] = bodies(1);
      placeRelayed(body!, localAt(8), nextWrite());
      releaseRelayed(body!, undefined);
      expect(body!.position.x).toBe(0);
    });

    it('shows the last sample of the holders, whichever joined last', () => {
      const [body] = bodies(1);
      const [first, last] = [holderAt(body!, 3), holderAt(body!, 5)];
      for (const targets of [last!, first!]) sample(targets);
      placeRelayed(body!, localAt(8), nextWrite());
      releaseRelayed(body!, localAt(2));
      expect(body!.position.x).toBe(3);
    });

    it('lets a holder that joins later take the pose anew', () => {
      const [body] = bodies(1);
      placeRelayed(body!, localAt(8), nextWrite());
      releaseRelayed(body!, localAt(2));
      const targets = holderAt(body!, 3);
      sample(targets);
      targets.restore();
      expect(body!.position.x).toBe(2);
    });
  });
});
