import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import { writeBindings, type WriterBinding } from '../../uniforms/bindingTable.js';
import { frameOf, SHADOW, SUN } from '../sceneFeatures.testkit.js';
import { compatibilityFrame, type CompatibilityFrame } from './compatibilityFrame.js';
import { addedPassUniform } from './directionalPasses.js';
import { addedShadowBindingsOf, SHADOW_BINDINGS } from './directionalShadowRows.js';

const first = { ...SUN, shadow: SHADOW };
const second = {
  ...SUN,
  direction: new THREE.Vector3(1, 0, 0),
  shadow: { ...SHADOW, normalBiases: [0.5, 1, 1.5, 2] },
};

function readPass(
  rows: readonly WriterBinding<CompatibilityFrame>[],
  frame: CompatibilityFrame,
  pass: number
) {
  const values = new Map(rows.map(({ uniform }) => [uniform, new THREE.Uniform<unknown>(null)]));
  writeBindings(rows, values, frame);
  return (member: string) => values.get(addedPassUniform(pass, member))!.value;
}

describe('SHADOW_BINDINGS', () => {
  it('does not query each shadow field again after the frame finds no shadowed suns', () => {
    let reads = 0;
    const daylight = {
      ...SUN,
      get shadow() {
        reads++;
        return undefined;
      },
    };
    const frame = compatibilityFrame(frameOf({ directionalLights: [daylight] }));
    expect(frame.shadowedSunCount).toBe(0);
    const initialReads = reads;
    const rows = new Map(SHADOW_BINDINGS.map(({ uniform }) => [uniform, { array: [] }]));
    writeBindings(SHADOW_BINDINGS, rows, frame);
    expect(reads).toBe(initialReads);
  });
});

describe('addedShadowBindingsOf', () => {
  it('takes the direction and split biases of the second shadowed sun for the first added pass', () => {
    const frame = compatibilityFrame(frameOf({ directionalLights: [first, SUN, second] }));
    const rows = addedShadowBindingsOf(frame.viewDirections);
    const value = readPass(rows, frame, 1);

    expect(value('direction')).toEqual(new THREE.Vector3(1, 0, 0));
    expect(value('shadow_normal_bias')).toEqual(new THREE.Vector4(0.5, 1, 1.5, 2));
  });

  it('clears a pass when its sun leaves the scene', () => {
    const directionalLights = [first, second];
    const scene = frameOf({ directionalLights });
    const frame = compatibilityFrame(scene);
    const rows = addedShadowBindingsOf(frame.viewDirections);
    expect(readPass(rows, frame, 1)('direction')).toEqual(second.direction);

    directionalLights.pop();
    const next = compatibilityFrame(scene);
    expect(addedShadowBindingsOf(next.viewDirections)).toBe(rows);
    const value = readPass(rows, next, 1);
    expect(value('direction')).toEqual(new THREE.Vector3());
    expect(value('shadow_normal_bias')).toEqual(new THREE.Vector4(0, 0, 0, 0));
    expect(value('shadow_matrix1')).toEqual(new THREE.Matrix4().makeScale(0, 0, 0));
  });

  it('preserves the fourth split of the last pass while a nested view draws', () => {
    const pass = MAX_DIRECTIONAL_LIGHTS - 1;
    const directionalLights = [...Array.from({ length: pass }, () => ({ ...first })), second];
    const outer = compatibilityFrame(frameOf({ directionalLights }));
    const scene = frameOf({ directionalLights });
    scene.camera.position.x = 2;
    const inner = compatibilityFrame(scene);

    const before = readPass(addedShadowBindingsOf(outer.viewDirections), outer, pass);
    const nested = readPass(addedShadowBindingsOf(inner.viewDirections), inner, pass);
    const split = new THREE.Matrix4().makeScale(0.5, 0.25, -0.125);
    expect(before('direction')).toEqual(second.direction);
    expect(nested('shadow_matrix4')).toEqual(split.clone().setPosition(1.75, 0.5, 0.5));
    expect(before('shadow_matrix4')).toEqual(split.setPosition(0.75, 0.5, 0.5));
  });
});
