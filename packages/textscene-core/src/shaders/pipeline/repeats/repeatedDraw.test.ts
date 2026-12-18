import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  drawnRepeatOf,
  noteDrawnGeometry,
  RepeatedDraw,
  repeatedDrawOf,
  RepeatedDraws,
} from './repeatedDraw';

describe('RepeatedDraw', () => {
  it("draws the source's buffers, one instance a member", () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    const [first, second] = [new THREE.Object3D(), new THREE.Object3D()];

    draw.start(first);
    draw.add(second);

    expect(draw.geometry.attributes).toBe(source.attributes);
    expect(draw.geometry.instanceCount).toBe(2);
    expect(draw.members).toEqual([first, second]);
  });

  it('starts a new run with its first member alone', () => {
    const draw = new RepeatedDraw(new THREE.BoxGeometry());
    draw.start(new THREE.Object3D());
    draw.add(new THREE.Object3D());
    const next = new THREE.Object3D();

    draw.start(next);

    expect([draw.members, draw.geometry.instanceCount]).toEqual([[next], 1]);
  });

  it('goes with its source when the source is disposed', () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    let disposed = false;
    draw.geometry.addEventListener('dispose', () => (disposed = true));

    source.dispose();

    expect(disposed).toBe(true);
  });
});

describe('drawnRepeatOf', () => {
  it("answers the members of the draw under way, for that draw's first member", () => {
    const draw = new RepeatedDraw(new THREE.BoxGeometry());
    const first = new THREE.Object3D();
    draw.start(first);
    draw.add(new THREE.Object3D());

    noteDrawnGeometry(draw.geometry);

    expect(drawnRepeatOf(first)).toBe(draw.members);
  });

  it('answers null for a draw of one object alone', () => {
    noteDrawnGeometry(new THREE.BoxGeometry());

    expect(drawnRepeatOf(new THREE.Object3D())).toBeNull();
  });
});

describe('repeatedDrawOf', () => {
  it('finds the repeated draw of its geometry', () => {
    const draw = new RepeatedDraw(new THREE.BoxGeometry());

    expect(repeatedDrawOf(draw.geometry)).toBe(draw);
  });

  it('answers none for a source geometry or no geometry', () => {
    expect([repeatedDrawOf(new THREE.BoxGeometry()), repeatedDrawOf(null)]).toEqual([undefined, undefined]);
  });
});

describe('RepeatedDraws', () => {
  it('gives each run of one source its own draw until a reset, then the same ones again', () => {
    const source = new THREE.BoxGeometry();
    const draws = new RepeatedDraws();
    const before = [draws.take(source), draws.take(source)];

    draws.reset();

    expect(before[0]).not.toBe(before[1]);
    expect([draws.take(source), draws.take(source)]).toEqual(before);
  });
});
