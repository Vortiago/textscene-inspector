import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { reflectionWords, type ReflectionProbe } from './reflectionProbes.js';

function probe(fields: Partial<ReflectionProbe> = {}): ReflectionProbe {
  return {
    transform: new THREE.Matrix4().makeTranslation(1, 2, 3),
    size: new THREE.Vector3(4, 6, 8),
    originOffset: new THREE.Vector3(0.5, 0, -0.5),
    intensity: 0.75,
    blendDistance: 1.5,
    ambientMode: 2,
    ambient: new THREE.Color(0.25, 0.5, 1),
    cullMask: 0xfffff,
    isInterior: true,
    boxProjection: true,
    atlasLayer: 3,
    capturedExposure: 1,
    ...fields,
  };
}

/** A camera at the origin looking down -Z, as Godot's default camera. */
const cameraWorld = new THREE.Matrix4();

describe('the reflections buffer', () => {
  it("lays one probe out as Godot's ReflectionData (light_data_inc.glsl:37-55)", () => {
    const words = reflectionWords([probe()], cameraWorld, null);
    const floats = new Float32Array(words.buffer);

    expect(words).toHaveLength(36);
    expect([...floats.slice(0, 7)]).toEqual([2, 3, 4, 3, 0.5, 0, -0.5]);
    expect(words[7]).toBe(0xfffff);
    expect([...floats.slice(8, 13)]).toEqual([0.25, 0.5, 1, 0.75, 1.5]);
    expect([...words.slice(13, 16)]).toEqual([0, 1, 2]);
    expect(floats[16]).toBe(1);
  });

  it('holds the camera space to probe space matrix, as `local_matrix`', () => {
    const movedCamera = new THREE.Matrix4().makeTranslation(0, 0, 5);
    const floats = new Float32Array(reflectionWords([probe()], movedCamera, null).buffer);

    // A point 5 ahead of a camera at z 5 is the world origin, at (-1, -2, -3) in the probe's space.
    const local = new THREE.Vector3(0, 0, -5).applyMatrix4(new THREE.Matrix4().fromArray(floats, 20));
    expect(local.toArray()).toEqual([-1, -2, -3]);
  });

  it('scales the capture by the render exposure over the captured one, and by 1 with none', () => {
    const exposed = new Float32Array(
      reflectionWords([probe({ capturedExposure: 2 })], cameraWorld, 0.5).buffer
    );
    const unexposed = new Float32Array(
      reflectionWords([probe({ capturedExposure: 2 })], cameraWorld, null).buffer
    );

    expect(exposed[16]).toBe(0.25);
    expect(unexposed[16]).toBe(1);
  });

  it('lays each probe after the last, in the order given', () => {
    const words = reflectionWords([probe(), probe({ atlasLayer: 7 })], cameraWorld, null);

    expect(words).toHaveLength(72);
    expect(new Float32Array(words.buffer)[36 + 3]).toBe(7);
  });
});
