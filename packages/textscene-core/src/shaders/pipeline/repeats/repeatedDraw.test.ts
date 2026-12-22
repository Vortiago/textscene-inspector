import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  drawnRepeatOf,
  drawRepeatsThroughSources,
  endDrawnRun,
  isDrawnAsRun,
  RepeatedDraw,
  repeatedDrawOf,
  RepeatedDraws,
  startDrawnRun,
} from './repeatedDraw';

const MATERIAL = new THREE.MeshBasicMaterial();

describe('RepeatedDraw', () => {
  it("draws the source's buffers, one instance a member", () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    const [first, second] = [new THREE.Object3D(), new THREE.Object3D()];

    draw.start(first, 0);
    draw.add(second);

    expect(draw.geometry.attributes).toBe(source.attributes);
    expect(draw.geometry.instanceCount).toBe(2);
    expect(draw.members).toEqual([first, second]);
  });

  it('starts a new run with its first member alone', () => {
    const draw = new RepeatedDraw(new THREE.BoxGeometry());
    draw.start(new THREE.Object3D(), 0);
    draw.add(new THREE.Object3D());
    const next = new THREE.Object3D();

    draw.start(next, 0);

    expect([draw.members, draw.geometry.instanceCount]).toEqual([[next], 1]);
  });
});

interface InstancedFields {
  isInstancedBufferGeometry?: boolean;
  instanceCount?: number;
}

/** A run of `count` members of a box of its own. */
function runOf(count: number): RepeatedDraw {
  const draw = new RepeatedDraw(new THREE.BoxGeometry());
  draw.start(new THREE.Object3D(), 0);
  for (let index = 1; index < count; index++) draw.add(new THREE.Object3D());
  return draw;
}

type Drawn = [THREE.BufferGeometry, boolean | undefined, number | undefined];

/** A renderer that records what each draw reaches, wrapped as the previewer wraps one. */
function recordingRenderer() {
  const drawn: Drawn[] = [];
  const ranges: [number, number][] = [];
  const renderer = {
    renderBufferDirect(_c: unknown, _s: unknown, geometry: THREE.BufferGeometry) {
      const instanced = geometry as InstancedFields;
      ranges.push([geometry.drawRange.start, geometry.drawRange.count]);
      drawn.push([geometry, instanced.isInstancedBufferGeometry, instanced.instanceCount]);
    },
  } as unknown as THREE.WebGLRenderer;
  drawRepeatsThroughSources(renderer);
  const drawOf = (geometry: THREE.BufferGeometry) =>
    renderer.renderBufferDirect(null!, null!, geometry, null!, new THREE.Mesh(), null!);
  return { drawn, ranges, drawOf };
}

describe('drawRepeatsThroughSources', () => {
  it('draws a run through its source, instanced once for each member', () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    draw.start(new THREE.Object3D(), 0);
    draw.add(new THREE.Object3D());
    const { drawn, drawOf } = recordingRenderer();

    drawOf(draw.geometry);

    expect(drawn).toEqual([[source, true, 2]]);
    expect((source as InstancedFields).isInstancedBufferGeometry).toBeFalsy();
  });

  it("draws the run's range, which a level of detail sets, and gives the source its own back", () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    draw.start(new THREE.Object3D(), 0);
    draw.geometry.setDrawRange(6, 12);
    const { ranges, drawOf } = recordingRenderer();

    drawOf(draw.geometry);

    expect(ranges).toEqual([[6, 12]]);
    expect([source.drawRange.start, source.drawRange.count]).toEqual([0, Infinity]);
  });

  it('makes the run the draw under way while it draws, and none after', () => {
    const run = runOf(2);
    let seenWhileDrawing: readonly THREE.Object3D[] | null = null;
    const renderer = {
      renderBufferDirect() {
        seenWhileDrawing = drawnRepeatOf(run.members[0]!);
      },
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(renderer);

    renderer.renderBufferDirect(null!, null!, run.geometry, null!, new THREE.Mesh(), null!);

    expect([seenWhileDrawing, drawnRepeatOf(run.members[0]!)]).toEqual([run.members, null]);
  });

  it('puts back the outer run when a render nested in its draw ends', () => {
    const [outer, nested] = [runOf(2), runOf(2)];
    let seenAfterNested: readonly THREE.Object3D[] | null = null;
    const nesting = {
      renderBufferDirect(_c: unknown, _s: unknown, geometry: THREE.BufferGeometry) {
        if (geometry !== outer.source) return;
        nesting.renderBufferDirect(null!, null!, nested.geometry, null!, new THREE.Mesh(), null!);
        seenAfterNested = drawnRepeatOf(outer.members[0]!);
      },
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(nesting);

    nesting.renderBufferDirect(null!, null!, outer.geometry, null!, new THREE.Mesh(), null!);

    expect(seenAfterNested).toBe(outer.members);
  });

  it("draws a lone draw of the source, nested in the run's draw, with the source's own fields", () => {
    const run = runOf(3);
    run.geometry.setDrawRange(6, 12);
    let drawnAlone: [boolean | undefined, number, number] | null = null;
    const nesting = {
      renderBufferDirect(
        _c: unknown,
        _s: unknown,
        geometry: THREE.BufferGeometry,
        _m: unknown,
        object: unknown
      ) {
        if (object !== run.members[0]) {
          drawnAlone = [
            (geometry as InstancedFields).isInstancedBufferGeometry,
            geometry.drawRange.start,
            geometry.drawRange.count,
          ];
          return;
        }
        nesting.renderBufferDirect(null!, null!, run.source, null!, new THREE.Mesh(), null!);
      },
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(nesting);

    nesting.renderBufferDirect(null!, null!, run.geometry, null!, run.members[0]!, null!);

    expect(drawnAlone).toEqual([undefined, 0, Infinity]);
  });

  it('passes any other draw through unchanged', () => {
    const geometry = new THREE.BoxGeometry();
    const { drawn, drawOf } = recordingRenderer();

    drawOf(geometry);

    expect(drawn).toEqual([[geometry, undefined, undefined]]);
  });
});

describe('drawnRepeatOf', () => {
  it("answers the members of the draw under way, for that draw's first member", () => {
    const run = runOf(2);
    const outer = startDrawnRun(run.geometry);

    const members = drawnRepeatOf(run.members[0]!);

    endDrawnRun(outer);
    expect(members).toBe(run.members);
  });

  it('answers null for a draw of one object alone', () => {
    const outer = startDrawnRun(new THREE.BoxGeometry());

    const members = drawnRepeatOf(new THREE.Object3D());

    endDrawnRun(outer);
    expect(members).toBeNull();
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
  it("keeps a material's draws when another material's runs of the source come first", () => {
    const source = new THREE.BoxGeometry();
    const draws = new RepeatedDraws();
    const alone = draws.take(source, MATERIAL);
    draws.reset();

    draws.take(source, new THREE.MeshBasicMaterial());

    expect(draws.take(source, MATERIAL)).toBe(alone);
  });

  it('gives each run of one source its own draw until a reset, then the same ones again', () => {
    const source = new THREE.BoxGeometry();
    const draws = new RepeatedDraws();
    const before = [draws.take(source, MATERIAL), draws.take(source, MATERIAL)];

    draws.reset();

    expect(before[0]).not.toBe(before[1]);
    expect([draws.take(source, MATERIAL), draws.take(source, MATERIAL)]).toEqual(before);
  });

  it("draws the source's attributes, groups and user data as they stand when a run starts", () => {
    const source = new THREE.BoxGeometry();
    const draw = new RepeatedDraw(source);
    source.copy(new THREE.PlaneGeometry());
    source.userData = { lod: 1 };

    draw.start(new THREE.Mesh(source), 0);

    expect(draw.geometry.attributes).toBe(source.attributes);
    expect(draw.geometry.groups).toBe(source.groups);
    expect(draw.geometry.userData).toBe(source.userData);
  });

  it('releases members of every taken run even when later renders use fewer runs', () => {
    const draws = new RepeatedDraws();
    const source = new THREE.BoxGeometry();
    const other = new THREE.BoxGeometry();
    const first = draws.take(source, MATERIAL);
    const unused = draws.take(source, MATERIAL);
    const absent = draws.take(other, MATERIAL);
    for (const run of [first, unused, absent]) {
      run.start(new THREE.Mesh(run.source), 0);
      run.add(new THREE.Mesh(run.source));
    }
    const geometry = first.geometry;
    const members = first.members;

    draws.reset();

    expect([first.members, unused.members, absent.members]).toEqual([[], [], []]);
    expect([first, unused, absent].map((run) => run.geometry.instanceCount)).toEqual([0, 0, 0]);

    const next = new THREE.Mesh(source);
    const reused = draws.take(source, MATERIAL);
    reused.start(next, 0);

    expect(reused).toBe(first);
    expect(reused.geometry).toBe(geometry);
    expect(reused.members).toBe(members);
    expect(reused.members).toEqual([next]);
    expect(reused.geometry.instanceCount).toBe(1);
    expect([unused.members, absent.members]).toEqual([[], []]);

    draws.reset();
    draws.reset();

    expect(reused.members).toEqual([]);
    expect(draws.take(source, MATERIAL)).toBe(first);
    expect(draws.take(source, MATERIAL)).toBe(unused);
    expect(draws.take(other, MATERIAL)).toBe(absent);
  });
});

describe('isDrawnAsRun', () => {
  it('holds for the source of a run only while the run draws', () => {
    const run = runOf(2);
    let isRunWhileDrawing = false;
    const renderer = {
      renderBufferDirect: () => void (isRunWhileDrawing = isDrawnAsRun(run.source)),
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(renderer);

    renderer.renderBufferDirect(null!, null!, run.geometry, null!, new THREE.Mesh(), null!);

    expect([isRunWhileDrawing, isDrawnAsRun(run.source)]).toEqual([true, false]);
  });

  it('does not hold for a geometry drawn alone', () => {
    const geometry = new THREE.BoxGeometry();
    let isRunWhileDrawing = true;
    const renderer = {
      renderBufferDirect: () => void (isRunWhileDrawing = isDrawnAsRun(geometry)),
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(renderer);

    renderer.renderBufferDirect(null!, null!, geometry, null!, new THREE.Mesh(), null!);

    expect(isRunWhileDrawing).toBe(false);
  });
});
