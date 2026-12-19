import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { truncate } from '@textscene/utils/truncate';
import {
  drawnRepeatOf,
  drawRepeatsThroughSources,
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
});

interface InstancedFields {
  isInstancedBufferGeometry?: boolean;
  instanceCount?: number;
}

describe('drawRepeatsThroughSources', () => {
  type Drawn = [THREE.BufferGeometry, boolean | undefined, number | undefined];
  const drawn: Drawn[] = [];
  let drawnRange: [number, number] = [0, 0];
  const renderer = {
    renderBufferDirect(_c: unknown, _s: unknown, geometry: THREE.BufferGeometry) {
      const instanced = geometry as InstancedFields;
      drawnRange = [geometry.drawRange.start, geometry.drawRange.count];
      drawn.push([geometry, instanced.isInstancedBufferGeometry, instanced.instanceCount]);
    },
  } as unknown as THREE.WebGLRenderer;
  drawRepeatsThroughSources(renderer);
  const drawOf = (geometry: THREE.BufferGeometry) =>
    renderer.renderBufferDirect(null!, null!, geometry, null!, new THREE.Mesh(), null!);

  it('draws a run through its source, instanced once for each member', () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    draw.start(new THREE.Object3D());
    draw.add(new THREE.Object3D());
    truncate(drawn, 0);

    drawOf(draw.geometry);

    expect(drawn).toEqual([[source, true, 2]]);
    expect((source as InstancedFields).isInstancedBufferGeometry).toBeFalsy();
  });

  it("draws the run's range, which a level of detail sets, and gives the source its own back", () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    draw.start(new THREE.Object3D());
    draw.geometry.setDrawRange(6, 12);

    drawOf(draw.geometry);

    expect(drawnRange).toEqual([6, 12]);
    expect([source.drawRange.start, source.drawRange.count]).toEqual([0, Infinity]);
  });

  it('leaves no run under way once the draw ends', () => {
    const draw = new RepeatedDraw(new THREE.BoxGeometry());
    const first = new THREE.Object3D();
    draw.start(first);
    draw.add(new THREE.Object3D());
    noteDrawnGeometry(draw.geometry);

    drawOf(draw.geometry);

    expect(drawnRepeatOf(first)).toBeNull();
  });

  it('passes any other draw through unchanged', () => {
    const geometry = new THREE.BoxGeometry();
    truncate(drawn, 0);

    drawOf(geometry);

    expect(drawn).toEqual([[geometry, undefined, undefined]]);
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
