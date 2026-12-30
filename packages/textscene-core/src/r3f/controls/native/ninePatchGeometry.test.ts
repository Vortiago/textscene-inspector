/**
 * `ninePatchGeometry` against Godot 4.6.3's `map_ninepatch_axis`
 * (`servers/rendering/renderer_rd/shaders/canvas.glsl:435-467`, called once
 * per axis at `:587-588`). Every expected number is worked by hand from that
 * function's branches, never from this renderer or a screenshot.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ninePatchMesh } from './ninePatchMesh';
import { editedProgram } from '../../programEdit/chunkPatch';
import { ninePatchGeometry, type NinePatchInput, type NinePatchGeometryBuffers } from './ninePatchGeometry';
import { AxisStretchMode, axisStretchModeOf } from '../../../godot/scene/gui';

interface Quad {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** Decodes the flat buffers back into per-quad corners, in emission order. */
/** Field-by-field `toBeCloseTo`, for a quad whose UVs carry float division. */
function expectQuadCloseTo(actual: Quad, expected: Quad): void {
  for (const key of Object.keys(expected) as (keyof Quad)[]) {
    expect(actual[key]).toBeCloseTo(expected[key]);
  }
}

function quads(buf: NinePatchGeometryBuffers): Quad[] {
  const out: Quad[] = [];
  const count = buf.positions.length / 12;
  for (let i = 0; i < count; i++) {
    const p = buf.positions.slice(i * 12, i * 12 + 12);
    const uv = buf.uvs.slice(i * 8, i * 8 + 8);
    out.push({
      x0: p[0]!,
      y0: p[1]!,
      x1: p[3]!,
      y1: p[7]!,
      u0: uv[0]!,
      v0: uv[1]!,
      u1: uv[2]!,
      v1: uv[5]!,
    });
  }
  return out;
}

const BASE: NinePatchInput = {
  rectSize: { x: 0, y: 0 },
  textureSize: { x: 0, y: 0 },
  regionOffset: { x: 0, y: 0 },
  regionSize: { x: 0, y: 0 },
  margin: { left: 0, top: 0, right: 0, bottom: 0 },
  axisH: AxisStretchMode.STRETCH,
  axisV: AxisStretchMode.STRETCH,
  drawCenter: true,
  snapsVertices: false,
};

describe('ninePatchGeometry in a viewport that snaps vertices', () => {
  it('keeps one quad, as only the corners Godot draws may move to a pixel (canvas.glsl:200,289)', () => {
    const draw = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 40.4, y: 30 },
      textureSize: { x: 20, y: 20 },
      regionSize: { x: 20, y: 20 },
      margin: { left: 4, top: 4, right: 4, bottom: 4 },
      snapsVertices: true,
    });
    expect(quads(draw)).toEqual([{ x0: 0, x1: 40.4, y0: 0, y1: 30, u0: 0, u1: 1, v0: 1, v1: 0 }]);
    expect(draw.tiled?.margin.left).toBe(4);
  });
});

describe('ninePatchGeometry — STRETCH', () => {
  it.each(['left', 'right', 'top', 'bottom'])('maps a negative %s margin inside the draw rect', (edge) => {
    const margin = { ...BASE.margin, [edge]: -5 };
    const draw = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 100, y: 80 },
      textureSize: { x: 40, y: 40 },
      regionSize: { x: 40, y: 40 },
      margin,
    });
    expect(quads(draw)).toMatchObject([{ x0: 0, y0: 0, x1: 100, y1: 80 }]);
    expect(draw.tiled?.margin).toEqual(margin);
  });

  it('no margins: one quad spanning the whole rect, full UV', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 50, y: 25 },
      textureSize: { x: 16, y: 8 },
      regionSize: { x: 16, y: 8 },
    });
    const q = quads(buf);
    expect(q).toHaveLength(1);
    expect(q[0]).toEqual({ x0: 0, x1: 50, y0: 0, y1: 25, u0: 0, u1: 1, v0: 1, v1: 0 });
  });

  it('symmetric margins on both axes: 9 cells, corners at native size, centre stretched', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 40, y: 30 },
      textureSize: { x: 20, y: 20 },
      regionSize: { x: 20, y: 20 },
      margin: { left: 4, top: 4, right: 4, bottom: 4 },
    });
    const q = quads(buf);
    expect(q).toHaveLength(9);
    expect(buf.positions).toHaveLength(9 * 12);
    expect(buf.indices).toHaveLength(9 * 6);

    // Row-major emission order: y-cells outer, x-cells inner, so the top-left
    // corner is quad 0.
    expectQuadCloseTo(q[0]!, { x0: 0, x1: 4, y0: 0, y1: 4, u0: 0, u1: 0.2, v0: 1, v1: 0.8 });
    // Centre: x-middle (dest [4,36) ⇐ src [4,16)) × y-middle (dest [4,26) ⇐ src [4,16)).
    expectQuadCloseTo(q[4]!, { x0: 4, x1: 36, y0: 4, y1: 26, u0: 0.2, u1: 0.8, v0: 0.8, v1: 0.2 });
    // Bottom-right corner.
    expectQuadCloseTo(q[8]!, { x0: 36, x1: 40, y0: 26, y1: 30, u0: 0.8, u1: 1, v0: 0.2, v1: 0 });
  });
});

describe('ninePatchGeometry — TILE', () => {
  const TILE_INPUT: NinePatchInput = {
    ...BASE,
    rectSize: { x: 45, y: 20 },
    textureSize: { x: 20, y: 20 },
    regionSize: { x: 20, y: 20 },
    margin: { left: 5, top: 0, right: 5, bottom: 0 },
    axisH: AxisStretchMode.TILE,
    axisV: AxisStretchMode.STRETCH,
  };

  it('tiles the middle strip at native size, cropping the final partial tile from its own start', () => {
    const q = quads(ninePatchGeometry(TILE_INPUT));
    // corner(0,5) + 3 full 10px tiles + 1 partial 5px tile + corner(40,45).
    expect(q).toHaveLength(6);
    expect(q.map((c) => [c.x0, c.x1])).toEqual([
      [0, 5],
      [5, 15],
      [15, 25],
      [25, 35],
      [35, 40],
      [40, 45],
    ]);
    // Every full tile shows the same middle strip.
    for (const tile of q.slice(1, 4)) {
      expect(tile.u0).toBeCloseTo(0.25);
      expect(tile.u1).toBeCloseTo(0.75);
    }
    // The partial tile is cropped from the strip's start, not its end.
    expect(q[4]!.u0).toBeCloseTo(0.25);
    expect(q[4]!.u1).toBeCloseTo(0.5);
    // Corners stay at native size, unstretched.
    expect(q[0]).toMatchObject({ u0: 0, u1: 0.25 });
    expect(q[5]).toMatchObject({ u0: 0.75, u1: 1 });
  });

  it('uses affine cells for a regular fractional crop with mixed modes', () => {
    const mesh = ninePatchMesh({
      ...TILE_INPUT,
      rectSize: { x: 128, y: 128 },
      textureSize: { x: 9, y: 7 },
      regionOffset: { x: 1, y: 1 },
      regionSize: { x: 4.75, y: 4.25 },
      margin: { left: 1, top: 1, right: 1, bottom: 1 },
      axisV: AxisStretchMode.TILE_FIT,
    })!;
    expect(mesh.injection).toBeUndefined();
    expect(mesh.geometry.getIndex()!.count).toBe(48 * 58 * 6);
    mesh.geometry.dispose();
  });

  it.each([AxisStretchMode.TILE, AxisStretchMode.TILE_FIT])(
    'bounds both axes including edges in mode %i',
    (mode) => {
      const input = {
        ...TILE_INPUT,
        rectSize: { x: 64, y: 64 },
        regionSize: { x: 3, y: 3 },
        margin: { left: 1, top: 1, right: 1, bottom: 1 },
        axisH: mode,
        axisV: mode,
      };
      expect(ninePatchGeometry(input).indices).toHaveLength(64 * 64 * 6);
      for (const rectSize of [
        { x: 65, y: 32 },
        { x: 32, y: 65 },
        { x: 4096, y: 3 },
      ]) {
        const draw = ninePatchGeometry({ ...input, rectSize });
        expect(draw.indices).toHaveLength(6);
        expect(draw.tiled).toBeDefined();
      }
      const subpixel = ninePatchGeometry({
        ...input,
        rectSize: { x: 4, y: 4 },
        regionSize: { x: 2.5, y: 3 },
      });
      expect(subpixel.tiled).toBeDefined();
      for (const edge of ['left', 'right', 'top', 'bottom']) {
        const margin = { ...BASE.margin, [edge]: -8 };
        const draw = ninePatchGeometry({
          ...input,
          rectSize: { x: 96, y: 8 },
          textureSize: { x: 16, y: 8 },
          regionSize: { x: 8, y: 8 },
          margin,
        });
        expect(draw.indices).toHaveLength(6);
        expect(draw.tiled?.margin).toEqual(margin);
      }
      expect(ninePatchMesh({ ...input, margin: BASE.margin, drawCenter: false })).toBeNull();
    }
  );

  it('keeps a collapsed source fixed while tiling on the other axis', () => {
    const mesh = ninePatchMesh({
      ...TILE_INPUT,
      regionOffset: { x: 0, y: 3 },
      regionSize: { x: 20, y: 0 },
      axisV: AxisStretchMode.TILE_FIT,
    })!;
    expect(mesh.geometry.getAttribute('patchY').getY(0)).toBe(0);
    expect(mesh.geometry.getAttribute('patchRegion').getY(0)).toBeCloseTo(0.15);
    expect(mesh.geometry.getAttribute('patchRegion').getW(0)).toBe(0);
    mesh.geometry.dispose();
  });

  it('remaps source pixels before the view transform and resolves nearest Y ties on filter changes', () => {
    const mesh = ninePatchMesh({ ...TILE_INPUT, rectSize: { x: 1000, y: 20 } })!;
    const shader = { ...THREE.ShaderLib.basic, uniforms: {} as Record<string, THREE.IUniform> };
    const material = new THREE.MeshBasicMaterial({ map: new THREE.Texture() });
    mesh.injection!.onBeforeCompile.call(material, shader);
    expect(shader.uniforms.patchNearest!.value).toBe(false);
    material.map!.magFilter = THREE.NearestFilter;
    material.map!.minFilter = THREE.NearestFilter;
    expect(shader.uniforms.patchNearest!.value).toBe(true);
    material.map!.dispose();
    material.dispose();
    editedProgram(
      shader,
      {
        vertex: [{ three: '#include <uv_vertex>', godot: THREE.ShaderChunk.uv_vertex }],
        fragment: [
          { three: '#include <uv_pars_fragment>', godot: THREE.ShaderChunk.uv_pars_fragment },
          { three: '#include <map_pars_fragment>', godot: THREE.ShaderChunk.map_pars_fragment },
          { three: '#include <map_fragment>', godot: THREE.ShaderChunk.map_fragment },
        ],
      },
      'nine-patch test'
    );
    expect(shader.vertexShader).toContain('vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;');
    expect(shader.vertexShader).toContain('vPatchPixel = vec2(uv.x, 1.0 - uv.y) * vec2(patchX.x, patchY.x)');
    expect(shader.fragmentShader).toMatch(
      /varying vec2 vMapUv;[\s\S]*#define vMapUv ninePatchUv\(\)[\s\S]*texture2D\( map, vMapUv \)/
    );
    expect(shader.fragmentShader).toContain('if (period == 0.0) return beginMargin * pixelSize;');
    expect(shader.fragmentShader).toContain('mod(pixel - beginMargin, period)');
    expect(shader.fragmentShader).toContain('floor(lengthPx / max(period, 0.0000001) + 0.5)');
    expect(shader.fragmentShader).toContain('mod(ratio * scale, 1.0)');
    expect(shader.fragmentShader).toContain('center == 2 && vPatchModes.z == 0.0');
    expect(shader.fragmentShader).toContain('mapTransform * vec3(source.x, 1.0 - source.y, 1.0)');
    expect(shader.fragmentShader).toContain('fract(mapped.y * height) == 0.0');
    mesh.geometry.dispose();
  });

  it('draw_center = false hides every middle-on-both-axes cell, never an edge or corner', () => {
    const q = quads(ninePatchGeometry({ ...TILE_INPUT, drawCenter: false }));
    // The Y axis carries no margin, so every X cell is also middle on Y, and
    // only the two X corners survive.
    expect(q).toHaveLength(2);
    expect(q.map((c) => [c.x0, c.x1])).toEqual([
      [0, 5],
      [40, 45],
    ]);
  });
});

describe('ninePatchGeometry — TILE_FIT', () => {
  it('rounds to the nearest integer tile count and stretches each repeat to fit exactly', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 100, y: 10 },
      textureSize: { x: 26, y: 10 },
      regionSize: { x: 26, y: 10 },
      axisH: AxisStretchMode.TILE_FIT,
    });
    const q = quads(buf);
    // scale = floor(100/26 + 0.5) = floor(4.346) = 4; no corners (0 margin).
    expect(q).toHaveLength(4);
    expect(q.map((c) => [c.x0, c.x1])).toEqual([
      [0, 25],
      [25, 50],
      [50, 75],
      [75, 100],
    ]);
    // Every repeat shows the whole source strip.
    for (const cell of q) {
      expect(cell.u0).toBe(0);
      expect(cell.u1).toBe(1);
    }
  });
});

describe('ninePatchGeometry — region_rect windowing', () => {
  it('folds the region offset into every cell and normalises UVs by the FULL texture, not the region', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 20, y: 20 },
      textureSize: { x: 100, y: 100 },
      regionOffset: { x: 10, y: 20 },
      regionSize: { x: 40, y: 30 },
      margin: { left: 5, top: 5, right: 5, bottom: 5 },
    });
    const q = quads(buf);
    expect(q).toHaveLength(9);
    expect(q[0]).toEqual({ x0: 0, x1: 5, y0: 0, y1: 5, u0: 0.1, u1: 0.15, v0: 0.8, v1: 0.75 });
    expect(q[4]).toEqual({ x0: 5, x1: 15, y0: 5, y1: 15, u0: 0.15, u1: 0.45, v0: 0.75, v1: 0.55 });
    expect(q[8]).toEqual({ x0: 15, x1: 20, y0: 15, y1: 20, u0: 0.45, u1: 0.5, v0: 0.55, v1: 0.5 });
  });
});

// canvas.glsl:199,435-467
describe('ninePatchGeometry — a negative source size', () => {
  const input: NinePatchInput = {
    ...BASE,
    rectSize: { x: 100, y: 80 },
    textureSize: { x: 40, y: 40 },
    regionSize: { x: 40, y: 40 },
  };

  it('draws the whole source in reverse on that axis without margins', () => {
    const plain = quads(ninePatchGeometry(input));
    const mirrored = quads(ninePatchGeometry({ ...input, regionSize: { x: -40, y: 40 } }));
    expect(mirrored).toHaveLength(1);
    expect(plain[0]).toMatchObject({ x0: 0, x1: 100, y0: 0, y1: 80 });
    expect(mirrored[0]).toMatchObject({ x0: 100, x1: 0, y0: 0, y1: 80 });
  });

  it('counts the margins from the mirrored edge, and the tail margin before the source', () => {
    const margin = { left: 4, top: 0, right: 4, bottom: 0 };
    const [head, middle, tail] = quads(
      ninePatchGeometry({ ...input, regionSize: { x: -40, y: 40 }, margin })
    );
    // The tail samples texel -40 - (100 - pixel), and the middle spans the 4 to -44 between the margins.
    expectQuadCloseTo(head!, { ...head!, x0: 100, x1: 96, u0: 0, u1: 0.1 });
    expectQuadCloseTo(middle!, { ...middle!, x0: 96, x1: 4, u0: 0.1, u1: -1.1 });
    expectQuadCloseTo(tail!, { ...tail!, x0: 4, x1: 0, u0: -1.1, u1: -1 });
  });

  it('mirrors the one quad whose margins the fragment stage maps', () => {
    const margin = { left: -4, top: 0, right: 4, bottom: 0 };
    const draw = ninePatchGeometry({ ...input, regionSize: { x: -40, y: -40 }, margin });
    expect(quads(draw)).toMatchObject([{ x0: 100, x1: 0, y0: 80, y1: 0 }]);
    expect(draw.tiled?.regionSize).toEqual({ x: -40, y: -40 });
  });

  it.each([AxisStretchMode.TILE, AxisStretchMode.TILE_FIT])(
    'leaves a repeat of negative length to the fragment stage in mode %i',
    (axisH) => {
      const draw = ninePatchGeometry({ ...input, regionSize: { x: -40, y: 40 }, axisH });
      expect(quads(draw)).toMatchObject([{ x0: 100, x1: 0, y0: 0, y1: 80 }]);
      expect(draw.tiled?.regionSize).toEqual({ x: -40, y: 40 });
    }
  );

  it('reads a region that ends at the texture origin forwards', () => {
    const region = { ...input, textureSize: { x: 32, y: 32 }, regionOffset: { x: 32, y: 0 } };
    const draw = ninePatchGeometry({ ...region, regionSize: { x: -32, y: 32 } });
    expect(quads(draw)).toEqual([{ x0: 100, x1: 0, y0: 0, y1: 80, u0: 1, u1: 0, v0: 1, v1: 0 }]);
  });

  it('swaps the sides that unequal margins stand on', () => {
    const margin = { left: 9, top: 0, right: 12, bottom: 0 };
    const region = { ...input, textureSize: { x: 32, y: 32 }, regionOffset: { x: 32, y: 0 }, margin };
    const [left, middle, right] = quads(ninePatchGeometry({ ...region, regionSize: { x: -32, y: 32 } }));
    expectQuadCloseTo(left!, { ...left!, x0: 100, x1: 91, u0: 1, u1: 41 / 32 });
    expectQuadCloseTo(middle!, { ...middle!, x0: 91, x1: 12, u0: 41 / 32, u1: -12 / 32 });
    expectQuadCloseTo(right!, { ...right!, x0: 12, x1: 0, u0: -12 / 32, u1: 0 });
  });
});

describe('ninePatchGeometry — degenerate and error inputs', () => {
  it('a zero-width dest rect draws nothing', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 0, y: 20 },
      textureSize: { x: 10, y: 10 },
      regionSize: { x: 10, y: 10 },
    });
    expect(buf.positions).toHaveLength(0);
    expect(buf.indices).toHaveLength(0);
    expect(buf.uvs).toHaveLength(0);
  });

  // renderer_canvas_render_rd.cpp:2564-2574
  it('samples the whole texture for an empty source, whose margins count its pixels', () => {
    const input = {
      ...BASE,
      rectSize: { x: 120, y: 70 },
      textureSize: { x: 4, y: 8 },
      margin: { left: 1, top: 2, right: 1, bottom: 2 },
    };
    expect(ninePatchGeometry(input)).toEqual(ninePatchGeometry({ ...input, regionSize: input.textureSize }));
    expect(quads(ninePatchGeometry(input))[0]).toMatchObject({ u0: 0, u1: 0.25, v0: 1, v1: 0.75 });
  });

  it('an invalid (zero) texture size draws nothing', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 20, y: 20 },
      textureSize: { x: 0, y: 10 },
      regionSize: { x: 10, y: 10 },
    });
    expect(buf.positions).toHaveLength(0);
  });

  it('margins overlapping in dest space: the far corner clips from its own tail, no middle cell', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 10, y: 10 },
      textureSize: { x: 20, y: 10 },
      regionSize: { x: 20, y: 10 },
      margin: { left: 8, top: 0, right: 8, bottom: 0 },
    });
    const q = quads(buf);
    expect(q).toHaveLength(2);
    expect(q[0]).toMatchObject({ x0: 0, x1: 8, u0: 0, u1: 0.4 });
    expect(q[1]).toMatchObject({ x0: 8, x1: 10, u0: 0.9, u1: 1 });
  });

  it('stretches the middle back over a source region that the margins exceed', () => {
    const buf = ninePatchGeometry({
      ...BASE,
      rectSize: { x: 100, y: 10 },
      textureSize: { x: 15, y: 10 },
      regionSize: { x: 15, y: 10 },
      margin: { left: 10, top: 0, right: 10, bottom: 0 },
    });
    const q = quads(buf);
    expect(q).toHaveLength(3);
    const middle = q[1]!;
    expect(middle.x0).toBe(10);
    expect(middle.x1).toBe(90);
    // canvas.glsl:446-450
    const uAt = (ratio: number) => (10 + ratio * (15 - 10 - 10)) / 15;
    expect(middle.u0).toBeCloseTo(uAt(0));
    expect(middle.u1).toBeCloseTo(uAt(1));
  });
});

describe('axisStretchModeOf', () => {
  it('keeps a stored tile or tile-fit mode', () => {
    expect(axisStretchModeOf(1)).toBe(AxisStretchMode.TILE);
    expect(axisStretchModeOf(2)).toBe(AxisStretchMode.TILE_FIT);
  });

  it('reads an unknown mode as stretch (error path)', () => {
    expect(axisStretchModeOf(3)).toBe(AxisStretchMode.STRETCH);
  });

  it('reads an absent mode as stretch (edge case)', () => {
    expect(axisStretchModeOf(undefined)).toBe(AxisStretchMode.STRETCH);
  });
});
