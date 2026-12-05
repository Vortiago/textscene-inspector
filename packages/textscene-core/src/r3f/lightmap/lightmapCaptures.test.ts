import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { floatWord } from '../../godot/math/floatBits';
import { SH_FLOATS } from '../../godot/rendering/lightmapCapture';
import type { CaptureProbes } from '../../resources/lightmapgidata/captureProbes';
import { LightmapCaptures, type CaptureSubject } from './lightmapCaptures';
import { LightmapInstance } from './sceneLightmaps';

/** One tetrahedron round the origin, every point lit `l0` in each colour channel. */
function probesLit(l0: number): CaptureProbes {
  const sh = new Float32Array(4 * SH_FLOATS);
  for (let point = 0; point < 4; point++) sh.fill(l0, point * SH_FLOATS, point * SH_FLOATS + 3);
  return {
    points: new Float32Array([-10, -10, -10, 30, -10, -10, -10, 30, -10, -10, -10, 30]),
    tetrahedra: [0, 1, 2, 3],
    bsp: new Int32Array([floatWord(1), 0, 0, floatWord(100), -2147483648, -1]),
    sh,
  };
}

/** A LightmapGI at the origin whose capture spans a 4 m box. */
function lightmapLit(l0: number): LightmapInstance {
  const lightmap = new LightmapInstance(new THREE.Object3D());
  lightmap.bounds = { position: { x: -2, y: -2, z: -2 }, size: { x: 4, y: 4, z: 4 } };
  lightmap.captureProbes = probesLit(l0);
  return lightmap;
}

function subjectAt(x: number, path = 'Root/Ball'): CaptureSubject {
  return {
    links: { path },
    isIndexed: true,
    worldBox: (target) =>
      target.set(new THREE.Vector3(x - 0.5, -0.5, -0.5), new THREE.Vector3(x + 0.5, 0.5, 0.5)),
  };
}

/** A frustum that holds every point. */
const EVERYWHERE = new THREE.Frustum();
EVERYWHERE.planes.forEach((plane) => plane.set(new THREE.Vector3(1, 0, 0), Infinity));

/** A frustum that holds no point of the scene. */
const NOWHERE = new THREE.Frustum();
NOWHERE.planes.forEach((plane) => plane.set(new THREE.Vector3(1, 0, 0), -100));

const NO_LIGHTMAP = () => false;

function l0Of(captures: LightmapCaptures, subject: CaptureSubject): number {
  return new Float32Array(captures.words.buffer)[captures.indexOf(subject) * SH_FLOATS]!;
}

describe('the lightmap captures of dynamic instances (renderer_scene_cull.cpp:2053-2132)', () => {
  it("gives an instance in a lightmap's bounds the probes' SH at its centre", () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(0);
    captures.add(ball, () => {});
    captures.step([lightmapLit(0.5)], NO_LIGHTMAP, EVERYWHERE, 0);

    expect(captures.indexOf(ball)).toBe(0);
    expect(l0Of(captures, ball)).toBeCloseTo(0.5, 6);
  });

  it('captures nothing for an instance a LightmapGI bakes', () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(0);
    captures.add(ball, () => {});
    captures.step([lightmapLit(0.5)], () => true, EVERYWHERE, 0);

    expect(captures.indexOf(ball)).toBe(-1);
  });

  it('captures nothing for an instance whose box meets no lightmap', () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(9);
    captures.add(ball, () => {});
    captures.step([lightmapLit(0.5)], NO_LIGHTMAP, EVERYWHERE, 0);

    expect(captures.indexOf(ball)).toBe(-1);
  });

  it('captures black for an instance whose box meets the bounds but whose centre is outside them', () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(2.4);
    captures.add(ball, () => {});
    captures.step([lightmapLit(0.5)], NO_LIGHTMAP, EVERYWHERE, 0);

    expect(captures.indexOf(ball)).toBe(0);
    expect(l0Of(captures, ball)).toBe(0);
  });

  it('moves toward a new target by the update speed times the frame time, and asks for the next frame', () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(0);
    const requestFrame = vi.fn();
    captures.add(ball, requestFrame);
    captures.step([lightmapLit(1)], NO_LIGHTMAP, EVERYWHERE, 0);
    captures.step([lightmapLit(2)], NO_LIGHTMAP, EVERYWHERE, 0.01);

    expect(l0Of(captures, ball)).toBeCloseTo(1.15, 5);
    expect(requestFrame).toHaveBeenCalled();
  });

  it('moves once per frame by the frame time, whatever renders the frame holds (renderer_scene_cull.cpp:3115)', () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(0);
    captures.add(ball, () => {});
    captures.step([lightmapLit(1)], NO_LIGHTMAP, EVERYWHERE, 0);
    captures.step([lightmapLit(2)], NO_LIGHTMAP, NOWHERE, 0.01);
    captures.step([lightmapLit(2)], NO_LIGHTMAP, EVERYWHERE, 0.01);
    captures.step([lightmapLit(2)], NO_LIGHTMAP, EVERYWHERE, 0.01);

    expect(l0Of(captures, ball)).toBeCloseTo(1.15, 5);
  });

  it('gives the slots past the cap to the instances in view first (render_forward_clustered.cpp:1006-1017)', () => {
    const captures = new LightmapCaptures();
    for (let i = 0; i < 2048; i++) captures.add(subjectAt(-1, `Root/Behind${i}`), () => {});
    const inView = subjectAt(1);
    captures.add(inView, () => {});
    const rightHalf = new THREE.Frustum();
    rightHalf.planes.forEach((plane) => plane.set(new THREE.Vector3(1, 0, 0), Infinity));
    rightHalf.planes[0]!.set(new THREE.Vector3(1, 0, 0), 0);

    captures.step([lightmapLit(0.5)], NO_LIGHTMAP, rightHalf, 0);

    expect(captures.indexOf(inView)).not.toBe(-1);
  });

  it('holds the SH of an instance outside the view', () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(0);
    captures.add(ball, () => {});
    captures.step([lightmapLit(1)], NO_LIGHTMAP, EVERYWHERE, 0);
    captures.step([lightmapLit(2)], NO_LIGHTMAP, NOWHERE, 0.01);

    expect(l0Of(captures, ball)).toBe(1);
  });

  it('frees every capture once the scene holds no LightmapGI', () => {
    const captures = new LightmapCaptures();
    const ball = subjectAt(0);
    captures.add(ball, () => {});
    captures.step([lightmapLit(0.5)], NO_LIGHTMAP, EVERYWHERE, 0);
    captures.clear();

    expect([captures.indexOf(ball), captures.words.length]).toEqual([-1, 0]);
  });
});
