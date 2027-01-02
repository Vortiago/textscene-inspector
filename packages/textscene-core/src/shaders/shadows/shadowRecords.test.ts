import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyShadowCasting, shadowCastingEffects } from '../../r3f/shadowCasting';
import { INSTANCE_DATA_BYTES } from '../../godot/rendering/surfaceRepeats';
import { writeInstanceWords } from '../spatial/instanceData';
import { transpileSpatial } from '../spatial/transpileSpatial';
import { BlockWords, SLOT_BYTES, UniformRanges } from '../uniforms/uniformBlock';
import { boxes, shadows } from './shadowList.testkit';
import { ShadowRecords } from './shadowRecords';

function packed(count: number, cube: boolean) {
  const members = boxes(count);
  for (const [index, box] of members.entries()) {
    applyShadowCasting(box, shadowCastingEffects(undefined));
    box.position.x = index * 0.1234567;
    box.scale.y = 1.345;
  }
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 32);
  camera.position.z = 0.1234;
  camera.rotation.x = 0.1;
  const scene = new THREE.Scene().add(...members);
  const list = shadows(scene, undefined, camera);
  const ranges = new UniformRanges(256);
  const records = new ShadowRecords(ranges);
  records.append(list, camera, cube);
  return { ranges, records, list, camera, members };
}

describe('ShadowRecords', () => {
  it('uses the single draw CPU product including rounding for every member', () => {
    const { ranges, records, camera, members } = packed(2, false);
    const expected = members.flatMap(
      (member) => new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, member.matrixWorld).elements
    );
    expect(records.extra).toBe(1);
    expect(ranges.changedBytes()).toBe(2 * 64);
    expect(ranges.words.floats.slice(0, 32)).toEqual(Float32Array.from(expected));
  });

  it('packs the world transform next to each face transform for cube distances', () => {
    const { ranges, camera, members } = packed(2, true);
    const expected = members.flatMap((member) => [
      ...new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, member.matrixWorld).elements,
      ...member.matrixWorld.elements,
    ]);
    expect(ranges.words.floats.slice(0, 64)).toEqual(Float32Array.from(expected));
  });

  it('uses the existing uniform for a single plain caster', () => {
    const { ranges, records, list } = packed(1, false);
    expect(list.draws[0]!.offset).toBeLessThan(0);
    expect(records.extra).toBe(0);
    expect(ranges.changedBytes()).toBe(0);
  });

  it('writes the translated record including instance fade, layers and nonuniform scale', () => {
    const { material } = transpileSpatial('shader_type spatial; void vertex() { VERTEX.x += 0.1; }', {
      renderingMethod: 'forward_plus',
      instanceFade: (object) => object.position.x + 0.5,
      instanceLayers: (object) => object.layers.mask,
    });
    const members = boxes(2, material);
    members[1]!.position.x = 0.25;
    members[1]!.layers.enable(3);
    members[1]!.scale.z = 1.2;
    const list = shadows(new THREE.Scene().add(...members));
    const ranges = new UniformRanges(256);
    const records = new ShadowRecords(ranges);
    records.append(list, new THREE.Camera(), false);
    expect(list.draws).toHaveLength(1);
    const row = new BlockWords(INSTANCE_DATA_BYTES / SLOT_BYTES);
    const expected = members.flatMap((member) => {
      writeInstanceWords(row, {
        world: member.matrixWorld,
        fade: member.position.x + 0.5,
        layers: member.layers.mask,
      });
      return Array.from(row.words);
    });
    expect(ranges.words.words.slice(0, expected.length)).toEqual(Uint32Array.from(expected));
    records.clear();
    expect(ranges.changedBytes()).toBe(0);
    expect(records.extra).toBe(0);
  });

  it('keeps the first view intact after the same camera turns to another face', () => {
    const { ranges, records, list, camera } = packed(2, true);
    const before = ranges.words.words.slice(0, 64);
    camera.rotation.y = Math.PI;
    camera.updateMatrixWorld();
    records.append(list, camera, true);
    expect(ranges.words.words.slice(0, 64)).toEqual(before);
    expect(ranges.words.words.slice(64, 128)).not.toEqual(before);
    expect(records.extra).toBe(2);
  });
});
