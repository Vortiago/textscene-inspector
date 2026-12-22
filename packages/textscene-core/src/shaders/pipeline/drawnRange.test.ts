import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { drawRange, restoreDrawnRange, skipDraw } from './drawnRange';

/** Four triangles in two groups. */
function twoGroups() {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2]);
  geometry.setDrawRange(0, 12);
  geometry.addGroup(0, 6, 0);
  geometry.addGroup(6, 6, 1);
  return geometry;
}

/** The ranges three draws from: the geometry's, then each group's. */
const rangesOf = ({ drawRange: { start, count }, groups }: THREE.BufferGeometry) =>
  [{ start, count }, ...groups].map((range) => [range.start, range.count]);

const WHOLE = [
  [0, 12],
  [0, 6],
  [6, 6],
];

const LOD = { start: 9, count: 3 };

const CAMERA = new THREE.PerspectiveCamera();
const SCENE = new THREE.Scene();

/** A renderer whose `render` runs `during`, and which counts the draws that reach three. */
function rendererThat(during: () => void = () => {}) {
  const drawn: THREE.BufferGeometry[] = [];
  const renderer = {
    render: () => during(),
    renderBufferDirect: (_camera: unknown, _scene: unknown, geometry: THREE.BufferGeometry) =>
      void drawn.push(geometry),
  } as unknown as THREE.WebGLRenderer;
  const draw = (geometry: THREE.BufferGeometry) =>
    renderer.renderBufferDirect(
      CAMERA,
      SCENE,
      geometry,
      new THREE.Material(),
      new THREE.Mesh(),
      null as never
    );
  return { renderer, drawn, draw };
}

describe('drawRange', () => {
  it('points the geometry and the drawn group at the range, and leaves the other group', () => {
    const geometry = twoGroups();
    drawRange(rendererThat().renderer, geometry, geometry.groups[1]!, LOD);
    const drawn = rangesOf(geometry);
    restoreDrawnRange();
    expect(drawn).toEqual([
      [9, 3],
      [0, 6],
      [9, 3],
    ]);
  });

  it('points the geometry alone at the range for a draw of no group', () => {
    const geometry = twoGroups();
    drawRange(rendererThat().renderer, geometry, null, LOD);
    const drawn = rangesOf(geometry);
    restoreDrawnRange();
    expect(drawn).toEqual([[9, 3], ...WHOLE.slice(1)]);
  });

  it('gives a render inside the draw the whole geometry, and the draw its range after it', () => {
    const geometry = twoGroups();
    let nested: number[][] = [];
    const { renderer } = rendererThat(() => (nested = rangesOf(geometry)));
    drawRange(renderer, geometry, geometry.groups[0]!, LOD);
    const before = rangesOf(geometry);
    renderer.render(SCENE, CAMERA);
    const after = rangesOf(geometry);
    restoreDrawnRange();
    expect(nested).toEqual(WHOLE);
    expect(after).toEqual(before);
  });
});

describe('skipDraw', () => {
  it('keeps the next draw of the geometry from three, and of no other', () => {
    const [skipped, other] = [twoGroups(), twoGroups()];
    const { renderer, drawn, draw } = rendererThat();
    skipDraw(renderer, skipped);
    draw(skipped);
    draw(other);
    restoreDrawnRange();
    draw(skipped);
    expect(drawn).toEqual([other, skipped]);
  });

  it('skips a draw that already reads an LOD, and gives the whole ranges back', () => {
    const geometry = twoGroups();
    const { renderer, drawn, draw } = rendererThat();
    drawRange(renderer, geometry, geometry.groups[0]!, LOD);
    skipDraw(renderer, geometry);
    draw(geometry);
    restoreDrawnRange();
    expect(drawn).toEqual([]);
    expect(rangesOf(geometry)).toEqual(WHOLE);
  });

  it('stays skipped after a render inside the draw that skips and draws the same geometry', () => {
    const geometry = twoGroups();
    const { renderer, drawn, draw } = rendererThat(() => {
      skipDraw(renderer, geometry);
      restoreDrawnRange();
      draw(geometry);
    });
    skipDraw(renderer, geometry);
    renderer.render(SCENE, CAMERA);
    draw(geometry);
    restoreDrawnRange();
    expect(drawn).toEqual([geometry]);
    expect(rangesOf(geometry)).toEqual(WHOLE);
  });
});

describe('restoreDrawnRange', () => {
  it('leaves the geometry alone when no draw read other indices', () => {
    const geometry = twoGroups();
    restoreDrawnRange();
    expect(rangesOf(geometry)).toEqual(WHOLE);
  });

  it('gives a geometry its ranges back at the end of a render that threw inside its draw (error path)', () => {
    const geometry = twoGroups();
    const { renderer } = rendererThat(() => {
      drawRange(renderer, geometry, geometry.groups[0]!, LOD);
      throw new Error('a hook of the app');
    });
    // The first draw of a renderer installs the scope that a render inside it takes.
    skipDraw(renderer, geometry);
    restoreDrawnRange();
    expect(() => renderer.render(SCENE, CAMERA)).toThrow('a hook of the app');
    expect(rangesOf(geometry)).toEqual(WHOLE);
  });
});
