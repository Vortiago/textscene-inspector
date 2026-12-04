import { describe, expect, it } from 'vitest';
import { parsedShader } from '../language/parseShader.js';
import { globalShaderUniforms, globalShaderUniformsOf } from './globalShaderUniforms.js';
import { nodeInstanceUniformsOf } from './nodeInstanceUniforms.js';
import { NodeInstanceValues } from './nodeInstanceValues.js';

const SPEED = parsedShader('shader_type spatial;\ninstance uniform float speed = 1.0;\n').tree.uniforms;
const BUFFER_SIZE = 4096;

const firstFloat = (node: NodeInstanceValues) =>
  new Float32Array(globalShaderUniforms(BUFFER_SIZE).words.buffer, node.location * 16, 1)[0];

describe('NodeInstanceValues', () => {
  it('holds no slots before a shader module reads them', () => {
    const node = new NodeInstanceValues(BUFFER_SIZE);
    node.setValues({ speed: '4.0' });

    expect(node.location).toBe(-1);
  });

  it('writes the values it held once a shader module declares them', () => {
    const node = new NodeInstanceValues(BUFFER_SIZE);
    node.setValues({ speed: '4.0' });
    nodeInstanceUniformsOf(node, {} as WebGL2RenderingContext).addMaterial(SPEED);

    expect(firstFloat(node)).toBe(4);
    node.free();
  });

  it('hands later values to the slots', () => {
    const node = new NodeInstanceValues(BUFFER_SIZE);
    nodeInstanceUniformsOf(node, {} as WebGL2RenderingContext).addMaterial(SPEED);
    node.setValues({ speed: '2.5' });

    expect(firstFloat(node)).toBe(2.5);
    node.free();
  });

  it('binds the WebGL context that draws the node to the buffer of its project', () => {
    const context = {} as WebGL2RenderingContext;
    nodeInstanceUniformsOf(new NodeInstanceValues(BUFFER_SIZE), context);

    expect(globalShaderUniformsOf(context)).toBe(globalShaderUniforms(BUFFER_SIZE));
  });
});
