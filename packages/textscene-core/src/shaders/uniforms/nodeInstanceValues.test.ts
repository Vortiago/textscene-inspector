import { describe, expect, it } from 'vitest';
import { parsedShader } from '../language/parseShader.js';
import { globalShaderUniformsOf } from './globalShaderUniforms.js';
import { nodeInstanceUniformsOf } from './nodeInstanceUniforms.js';
import { NodeInstanceValues } from './nodeInstanceValues.js';

const SPEED = parsedShader('shader_type spatial;\ninstance uniform float speed = 1.0;\n').tree.uniforms;
const TINT = parsedShader(
  'shader_type canvas_item;\ninstance uniform vec4 tint : source_color = vec4(0.2, 0.4, 0.6, 1.0);\n'
).tree.uniforms;
const BUFFER_SIZE = 4096;
const BUFFER = { bufferSize: BUFFER_SIZE, globals: [], linearisesInstanceColours: true };

const CONTEXT = {} as WebGL2RenderingContext;

const firstFloat = (node: NodeInstanceValues) =>
  new Float32Array(globalShaderUniformsOf(CONTEXT).words.buffer, node.location * 16, 1)[0];

describe('NodeInstanceValues', () => {
  it('holds no slots before a shader module reads them', () => {
    const node = new NodeInstanceValues(BUFFER);
    node.setValues({ speed: '4.0' });

    expect(node.location).toBe(-1);
  });

  it('writes the values it held once a shader module declares them', () => {
    const node = new NodeInstanceValues(BUFFER);
    node.setValues({ speed: '4.0' });
    nodeInstanceUniformsOf(node, CONTEXT).addMaterial(SPEED);

    expect(firstFloat(node)).toBe(4);
    node.free();
  });

  it('hands later values to the slots', () => {
    const node = new NodeInstanceValues(BUFFER);
    nodeInstanceUniformsOf(node, CONTEXT).addMaterial(SPEED);
    node.setValues({ speed: '2.5' });

    expect(firstFloat(node)).toBe(2.5);
    node.free();
  });

  it("allocates in the buffer of the WebGL context that draws the node, at its project's size", () => {
    const context = {} as WebGL2RenderingContext;
    nodeInstanceUniformsOf(new NodeInstanceValues(BUFFER), context);

    expect(globalShaderUniformsOf(context).bufferSize).toBe(BUFFER_SIZE);
  });

  it('passes the buffer colour conversion to the node slots', () => {
    const context = {} as WebGL2RenderingContext;
    const node = new NodeInstanceValues({ ...BUFFER, linearisesInstanceColours: false });
    node.setValues({ tint: 'Color(0.2, 0.4, 0.6, 1)' });
    nodeInstanceUniformsOf(node, context).addMaterial(TINT);

    const storage = globalShaderUniformsOf(context);
    expect([...new Float32Array(storage.words.buffer, node.location * 16, 4)]).toEqual([
      Math.fround(0.2),
      Math.fround(0.4),
      Math.fround(0.6),
      1,
    ]);
    node.free();
  });
});
