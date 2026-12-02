import { int, uniform, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { generatedFragmentShader } from '../generatedShader.testkit';
import type { StructValue } from '../language/emitValue.js';
import type { StructNode } from '../language/shaderTree.js';
import { UniformBufferBlock } from './uniformBufferBlock.js';

const POSITION = { file: 't.glsl', line: 1, column: 1 };

/** `Light` of `canvas_uniforms_inc.glsl:150-165`, cut to the members a read here needs: 32 bytes. */
const LIGHT: StructNode = {
  kind: 'struct',
  name: 'Light',
  members: [
    { name: 'color', type: 'vec4' },
    { name: 'flags', type: 'uint' },
    { name: 'height', type: 'float' },
  ],
  position: POSITION,
};

const structOf = (type: string) => (type === 'Light' ? LIGHT : undefined);

/** A fragment output that reads `value`, so three builds the read. */
const shown = (value: Node) => vec4(value as never) as unknown as Node;

function lightsBlock(elements: number) {
  const block = new UniformBufferBlock(
    [{ name: 'data', type: 'Light', isRuntimeSized: true }],
    'std430',
    structOf,
    elements
  );
  const data = (block.value as StructValue).members.get('data') as {
    count: number;
    element(index: Node | number): StructValue;
  };
  return { block, data };
}

describe('UniformBufferBlock', () => {
  it('sizes its array of no size to the elements it is given, and its block to their slots', () => {
    const { block, data } = lightsBlock(64);
    expect([data.count, block.node.slots]).toEqual([64, 128]);
  });

  it('reads a member from its lane of the uvec4 slot its offset is in, fetching no texel', () => {
    const { data } = lightsBlock(64);
    const text = generatedFragmentShader(shown(data.element(1).members.get('flags') as Node));
    // Element 1 starts at slot 2, and flags is 16 bytes in: slot 3, lane x.
    expect([
      /(\w+) = nodeUniform\d+\[\s*3\s*\];[\s\S]*\1\.x/.test(text),
      text.includes('texelFetch'),
    ]).toEqual([true, false]);
  });

  it('reads an element the stage computes at its first slot, two slots an element', () => {
    const { data } = lightsBlock(64);
    const index = int(uniform(1)) as unknown as Node;
    const text = generatedFragmentShader(shown(data.element(index).members.get('color') as Node));
    expect(text).toMatch(/\*\s*2\s*\)?\s*\]/);
  });

  it('loads a slot once for every lane a vector reads from it', () => {
    const { data } = lightsBlock(64);
    const index = int(uniform(1)) as unknown as Node;
    const text = generatedFragmentShader(shown(data.element(index).members.get('color') as Node));
    expect(text.match(/nodeUniform\d+\[ /g)).toHaveLength(1);
  });

  it('declares the block as a uvec4 array of its slots', () => {
    const { data } = lightsBlock(16);
    const text = generatedFragmentShader(shown(data.element(0).members.get('height') as Node));
    expect(text).toMatch(/uvec4 nodeUniform\d+\[32\]/);
  });
});
