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

/** What a draw reads of `geometry`: whether it is instanced, its instances and its range. */
function drawFieldsOf(geometry: THREE.BufferGeometry) {
  const { isInstancedBufferGeometry, instanceCount } = geometry as InstancedFields;
  const { start, count } = geometry.drawRange;
  return [Boolean(isInstancedBufferGeometry), instanceCount, start, count];
}

/** Draws `run` with a render inside the draw, which runs `inside`. Returns the fields drawn after it. */
function drawAround(run: RepeatedDraw, inside: (draw: (geometry: THREE.BufferGeometry) => void) => void) {
  let fieldsAfter: ReturnType<typeof drawFieldsOf> | undefined;
  let isInside = false;
  const drawOf = (geometry: THREE.BufferGeometry, object = new THREE.Object3D()) =>
    renderer.renderBufferDirect(null!, null!, geometry, null!, object, null!);
  const renderer = {
    render: () => inside(drawOf),
    renderBufferDirect() {
      if (isInside) return;
      isInside = true;
      try {
        renderer.render(null!, null!);
      } finally {
        fieldsAfter = drawFieldsOf(run.source);
      }
    },
  } as unknown as THREE.WebGLRenderer;
  drawRepeatsThroughSources(renderer);
  drawOf(run.geometry, run.members[0]);
  return fieldsAfter;
}

/** Draws `inside` directly from the draw of `run`. Returns the source's fields in each draw, inner first. */
function drawWithDrawInside(run: RepeatedDraw, inside: THREE.BufferGeometry) {
  const fields: ReturnType<typeof drawFieldsOf>[] = [];
  let isInside = false;
  const drawOf = (geometry: THREE.BufferGeometry) =>
    renderer.renderBufferDirect(null!, null!, geometry, null!, new THREE.Object3D(), null!);
  const renderer = {
    renderBufferDirect() {
      if (!isInside) {
        isInside = true;
        drawOf(inside);
      }
      fields.push(drawFieldsOf(run.source));
    },
  } as unknown as THREE.WebGLRenderer;
  drawRepeatsThroughSources(renderer);
  drawOf(run.geometry);
  return fields;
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

  it('gives a render inside its draw the source as it is, and draws the run after it', () => {
    const run = runOf(3);
    run.geometry.setDrawRange(6, 12);
    let fieldsInside: ReturnType<typeof drawFieldsOf> | undefined;

    const fieldsAfter = drawAround(run, () => (fieldsInside = drawFieldsOf(run.source)));

    expect(fieldsInside).toEqual([false, undefined, 0, Infinity]);
    expect(fieldsAfter).toEqual([true, 3, 6, 12]);
    expect(drawFieldsOf(run.source)).toEqual(fieldsInside);
  });

  it('starts a run of the same source inside its draw with the own range of the source', () => {
    const outer = runOf(2);
    outer.geometry.setDrawRange(6, 12);
    const inner = new RepeatedDraw(outer.source);

    const fieldsAfter = drawAround(outer, (draw) => {
      inner.start(new THREE.Object3D(), 0);
      draw(inner.geometry);
    });

    expect(inner.geometry.drawRange).toEqual({ start: 0, count: Infinity });
    expect(fieldsAfter).toEqual([true, 2, 6, 12]);
  });

  it('gives a draw of the source inside its draw the source as it is, and draws the run after it', () => {
    const run = runOf(3);
    run.geometry.setDrawRange(6, 12);

    expect(drawWithDrawInside(run, run.source)).toEqual([
      [false, undefined, 0, Infinity],
      [true, 3, 6, 12],
    ]);
  });

  it('keeps its own range around a draw of another run of the source inside its draw', () => {
    const outer = runOf(3);
    outer.geometry.setDrawRange(6, 12);
    const inner = new RepeatedDraw(outer.source);
    inner.start(new THREE.Object3D(), 0);
    inner.geometry.setDrawRange(18, 3);

    expect(drawWithDrawInside(outer, inner.geometry)).toEqual([
      [true, 1, 18, 3],
      [true, 3, 6, 12],
    ]);
    expect(drawFieldsOf(outer.source)).toEqual([false, undefined, 0, Infinity]);
  });

  it('makes the run the draw under way again after a draw inside it', () => {
    const run = runOf(2);
    let seenAfter: readonly THREE.Object3D[] | null = null;

    drawAround(run, (draw) => {
      draw(new THREE.BoxGeometry());
      seenAfter = drawnRepeatOf(run.members[0]!);
    });

    expect(seenAfter).toBe(run.members);
  });

  it('gives the source its own fields back when a render inside its draw throws (error path)', () => {
    const run = runOf(2);
    const throwing = () =>
      drawAround(run, () => {
        throw new Error('a render that fails');
      });

    expect(throwing).toThrow('a render that fails');
    expect(drawFieldsOf(run.source)).toEqual([false, undefined, 0, Infinity]);
  });

  it('draws on with its own range after a draw inside it that throws (error path)', () => {
    const run = runOf(3);
    run.geometry.setDrawRange(6, 12);
    let fieldsAfter: ReturnType<typeof drawFieldsOf> | undefined;
    let isInside = false;
    const drawOf = (geometry: THREE.BufferGeometry) =>
      renderer.renderBufferDirect(null!, null!, geometry, null!, new THREE.Object3D(), null!);
    const renderer = {
      renderBufferDirect() {
        if (isInside) throw new Error('a draw that fails');
        isInside = true;
        expect(() => drawOf(run.source)).toThrow('a draw that fails');
        fieldsAfter = drawFieldsOf(run.source);
      },
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(renderer);

    drawOf(run.geometry);

    expect(fieldsAfter).toEqual([true, 3, 6, 12]);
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
