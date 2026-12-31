import { PerspectiveCamera, Vector2, WebGPUCoordinateSystem } from 'three';
import { NodeFrame } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { TemplateBlock } from '../../template/templateBlock.js';
import { BlockWords } from '../../uniforms/uniformBlock.js';
import { lightAt } from '../positionalLights.testkit.js';
import { lightRowsOf, ViewInputs } from './lightRows.js';

describe('ViewInputs', () => {
  it('reuses the rows when new objects supply the same values', () => {
    const inputs = new ViewInputs();
    const camera = new PerspectiveCamera();
    expect(inputs.changed([lightAt(1, 2, 3)], camera)).toBe(true);
    expect(inputs.changed([lightAt(1, 2, 3)], camera.clone())).toBe(false);
    camera.coordinateSystem = WebGPUCoordinateSystem;
    expect(inputs.changed([lightAt(1, 2, 3)], camera)).toBe(true);
  });

  it.each([
    ['attenuation', 0.5],
    ['range', 4],
    ['bakeMode', 1],
    ['specular', 0],
    ['size', 0.3],
    ['spotAngle', 38],
  ] as const)('detects an edit to %s on the same light', (property, value) => {
    const inputs = new ViewInputs();
    const camera = new PerspectiveCamera();
    const light = { ...lightAt(0, 0, 0) };
    const lights = [light];
    inputs.changed(lights, camera);
    light[property] = value;
    expect(inputs.changed(lights, camera)).toBe(true);
    expect(inputs.changed(lights, camera)).toBe(false);
  });

  it('detects in-place edits to each component of the basis vectors and origin', () => {
    const inputs = new ViewInputs();
    const camera = new PerspectiveCamera();
    const light = lightAt(0, 0, 0);
    const lights = [light];
    inputs.changed(lights, camera);
    for (const column of [0, 4, 8, 12]) {
      for (const row of [0, 1, 2]) {
        const index = column + row;
        const pose = light.transform.elements;
        pose[index] = pose[index] === 0 ? -0 : 2;
        expect(inputs.changed(lights, camera), `component ${index}`).toBe(true);
        expect(inputs.changed(lights, camera)).toBe(false);
      }
    }
  });

  it('detects a change of shape and a return from an empty scene', () => {
    const inputs = new ViewInputs();
    const camera = new PerspectiveCamera();
    const light = { ...lightAt(0, 0, 0) };
    const lights = [light];
    inputs.changed(lights, camera);
    light.area = { size: new Vector2(1, 2) };
    expect(inputs.changed(lights, camera)).toBe(true);
    light.area.size.y = 3;
    expect(inputs.changed(lights, camera)).toBe(true);
    expect(inputs.changed([], camera)).toBe(true);
    expect(inputs.changed([], camera)).toBe(false);
    expect(inputs.changed(lights, camera)).toBe(true);
  });
});

describe('lightRowsOf', () => {
  function material() {
    return new TemplateBlock('rows', [{ name: 'colour', type: 'vec4' }], () => undefined);
  }

  function read(block: TemplateBlock, source: BlockWords) {
    lightRowsOf(block.node).supply(block, source);
    return block.node.wordsOf(new NodeFrame())!;
  }

  it('keeps the rows of a material until the host writes to it again', () => {
    const source = new BlockWords(1);
    const first = material();
    const second = material();
    source.setWord(0, 1);
    source.commitChanges();
    const held = read(first, source);
    source.setWord(0, 2);
    source.commitChanges();
    expect(read(second, source).words[0]).toBe(2);
    expect(held.words[0]).toBe(1);
    expect(read(first, source).words[0]).toBe(2);
  });

  it('recovers all changes when a material misses a revision', () => {
    const source = new BlockWords(1);
    const block = material();
    read(block, source);
    source.setWord(0, 1);
    source.commitChanges();
    source.setWord(2, 3);
    source.commitChanges();
    expect(read(block, source).words).toEqual(source.words);
  });

  it('compares the words of different sources with the same version', () => {
    const block = material();
    const left = new BlockWords(1);
    const right = new BlockWords(1);
    left.setWord(0, 1);
    left.commitChanges();
    right.setWord(1, 2);
    right.commitChanges();
    expect(read(block, left).words).toEqual(left.words);
    expect(read(block, right).words).toEqual(right.words);
  });
});
