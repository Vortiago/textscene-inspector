import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  copyWireframe,
  debugModeForcesAlphaPass,
  drawInWireframe,
  drawnMaterialOf,
  drawsDebugLines,
  drawsReplacements,
  drawWithDebugSurfaces,
  replacedMaterialOf,
  setDebugReplacements,
  type BuiltReplacement,
  type DebugSurfaces,
} from './debugSurfaces.js';
import { normalRoughnessDrawOf, setNormalRoughnessDraw } from './normalRoughnessDraws.js';
import { separateSpecularDrawOf, setSeparateSpecularDraw } from './separateSpecularDraws.js';

const SURFACES: readonly DebugSurfaces[] = ['own', 'lines', 'lighting', 'overdraw', 'shadow-splits'];

/** Runs `read` in a draw of each mode of `SURFACES`. */
const inEachMode = (read: () => unknown) =>
  SURFACES.map((mode) => drawWithDebugSurfaces(mode, read, undefined));

const built = (): BuiltReplacement => ({ material: new THREE.MeshBasicMaterial(), dispose: () => {} });

describe('setDebugReplacements', () => {
  it('builds each replacement once, at its first draw', () => {
    const surface = new THREE.MeshBasicMaterial();
    const build = vi.fn(built);
    setDebugReplacements(surface, build);
    expect(build).not.toHaveBeenCalled();
    drawWithDebugSurfaces('lighting', drawnMaterialOf, surface);
    drawWithDebugSurfaces('lighting', drawnMaterialOf, surface);
    expect(build.mock.calls).toEqual([['lighting']]);
  });

  it('disposes the replacements with the surface', () => {
    const surface = new THREE.MeshBasicMaterial();
    const dispose = vi.fn();
    setDebugReplacements(surface, () => ({ ...built(), dispose }));
    drawWithDebugSurfaces('overdraw', drawnMaterialOf, surface);
    surface.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('builds a new replacement for a surface that draws after its dispose (edge case)', () => {
    const surface = new THREE.MeshBasicMaterial();
    const replacements = [built(), built()];
    let builds = 0;
    setDebugReplacements(surface, () => replacements[builds++]!);
    drawWithDebugSurfaces('overdraw', drawnMaterialOf, surface);
    surface.dispose();
    expect(drawWithDebugSurfaces('overdraw', drawnMaterialOf, surface)).toBe(replacements[1]!.material);
  });
});

describe('replacedMaterialOf', () => {
  it('gives the surface a replacement stands in for', () => {
    const surface = new THREE.MeshBasicMaterial();
    setDebugReplacements(surface, built);
    const replacement = drawWithDebugSurfaces('lighting', drawnMaterialOf, surface);
    expect(replacedMaterialOf(replacement)).toBe(surface);
  });

  it('gives a surface itself in the mode that replaces it', () => {
    const surface = new THREE.MeshBasicMaterial();
    setDebugReplacements(surface, built);
    expect(drawWithDebugSurfaces('lighting', replacedMaterialOf, surface)).toBe(surface);
  });

  it('gives a material of no surface itself (edge case)', () => {
    const sky = new THREE.MeshBasicMaterial();
    expect(replacedMaterialOf(sky)).toBe(sky);
  });
});

describe('drawsReplacements', () => {
  it('is true in each mode with a material of its own', () => {
    expect(inEachMode(drawsReplacements)).toEqual([false, false, true, true, true]);
  });

  it('is false in a view that draws its own surfaces inside such a mode (edge case)', () => {
    const nested = () => drawWithDebugSurfaces('own', drawsReplacements, undefined);
    expect(drawWithDebugSurfaces('lighting', nested, undefined)).toBe(false);
  });

  it('is false outside any draw (error case)', () => {
    expect(drawsReplacements()).toBe(false);
  });
});

describe('debugModeForcesAlphaPass', () => {
  it('is true in Overdraw alone', () => {
    expect(inEachMode(debugModeForcesAlphaPass)).toEqual([false, false, false, true, false]);
  });

  it('is false in a view that draws its own surfaces inside an Overdraw one (edge case)', () => {
    const nested = () => drawWithDebugSurfaces('own', debugModeForcesAlphaPass, undefined);
    expect(drawWithDebugSurfaces('overdraw', nested, undefined)).toBe(false);
  });

  it('is false outside any draw (error case)', () => {
    expect(debugModeForcesAlphaPass()).toBe(false);
  });
});

describe('the surfaces a Wireframe view draws as lines', () => {
  const materials = () => [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()] as const;
  const drawsLines = (material: THREE.Material) => drawWithDebugSurfaces('lines', drawsDebugLines, material);

  it('are those set, in that mode alone', () => {
    const [surface] = materials();
    drawInWireframe(surface);
    expect(inEachMode(() => drawsDebugLines(surface))).toEqual([false, true, false, false, false]);
  });

  it('include a copy of one', () => {
    const [surface, prepass] = materials();
    drawInWireframe(surface);
    copyWireframe(surface, prepass);
    expect([drawsLines(prepass), drawsDebugLines(prepass)]).toEqual([true, false]);
  });

  it('leave out a copy of a material of no surface (edge case)', () => {
    const [sky, copy] = materials();
    copyWireframe(sky, copy);
    expect([drawsLines(copy), drawsDebugLines(copy)]).toEqual([false, false]);
  });

  it('keep a surface that a material of none is copied to (error case)', () => {
    const [sky, surface] = materials();
    drawInWireframe(surface);
    copyWireframe(sky, surface);
    expect(drawsLines(surface)).toBe(true);
  });
});

describe.each([
  { name: 'normal-roughness', drawOf: normalRoughnessDrawOf, setDraw: setNormalRoughnessDraw },
  { name: 'separate specular', drawOf: separateSpecularDrawOf, setDraw: setSeparateSpecularDraw },
])('the $name draw of a replaced surface', ({ drawOf, setDraw }) => {
  it('is the draw of its replacement', () => {
    const [surface, replacement] = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    const [own, replaced] = [{ material: surface }, { material: replacement }];
    setDebugReplacements(surface, () => ({ material: replacement, dispose: () => {} }));
    setDraw(surface, own);
    setDraw(replacement, replaced);
    expect([drawOf(surface), drawWithDebugSurfaces('lighting', drawOf, surface)]).toEqual([own, replaced]);
  });
});

describe('the normal-roughness draw of a surface the prepass leaves out', () => {
  it('is none for its replacement too (render_forward_clustered.cpp:1132)', () => {
    const [surface, replacement] = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    setDebugReplacements(surface, () => ({ material: replacement, dispose: () => {} }));
    setNormalRoughnessDraw(replacement, { material: replacement });
    expect(drawWithDebugSurfaces('lighting', normalRoughnessDrawOf, surface)).toBeNull();
  });

  it('is none in Overdraw, whose surfaces are all in the alpha pass (render_forward_clustered.cpp:1123)', () => {
    const surface = new THREE.MeshBasicMaterial();
    setNormalRoughnessDraw(surface, { material: surface });
    expect(drawWithDebugSurfaces('overdraw', normalRoughnessDrawOf, surface)).toBeNull();
  });
});

describe('drawWithDebugSurfaces', () => {
  it('ends its mode when the draw throws (error case)', () => {
    const surface = new THREE.MeshBasicMaterial();
    setDebugReplacements(surface, built);
    const fail = () => {
      throw new Error('a draw that fails');
    };
    expect(() => drawWithDebugSurfaces('lighting', fail, undefined)).toThrow('a draw that fails');
    expect(drawnMaterialOf(surface)).toBe(surface);
  });
});
