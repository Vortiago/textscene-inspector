import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GLOBAL_SHADER_BUFFER_SIZE } from '../../godot/rendering/globalShaderBuffer';
import {
  nodeInstanceUniformsOf,
  type NodeInstanceUniforms,
} from '../../shaders/uniforms/nodeInstanceUniforms';
import type { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';
import { useNodeInstanceValues } from './useNodeInstanceValues';

// Declared by hand: a .tsx file outside the transpiler may not import its parser (shaderScope.test.mjs).
const SPEED = [
  { scope: 'instance', name: 'speed', type: 'float', instanceIndex: 0 },
] as unknown as Parameters<NodeInstanceUniforms['addMaterial']>[0];

async function mounted(values: Readonly<Record<string, string>>) {
  let node: NodeInstanceValues | undefined;
  function Holder() {
    node = useNodeInstanceValues(values);
    return null;
  }
  const renderer = await ReactThreeTestRenderer.create(<Holder />);
  return { renderer, node: node! };
}

describe('useNodeInstanceValues', () => {
  it("holds the node's values", async () => {
    const { node } = await mounted({ speed: '4.0' });

    expect(node.values).toEqual({ speed: '4.0' });
  });

  it("sizes the slots by the project's buffer, the default with no project", async () => {
    const { node } = await mounted({});

    expect(node.buffer.bufferSize).toBe(DEFAULT_GLOBAL_SHADER_BUFFER_SIZE);
  });

  it('frees the slots on unmount (edge case)', async () => {
    const { renderer, node } = await mounted({});
    nodeInstanceUniformsOf(node, {} as WebGL2RenderingContext).addMaterial(SPEED);
    expect(node.location).toBeGreaterThanOrEqual(0);
    await renderer.unmount();

    expect(node.location).toBe(-1);
  });
});
