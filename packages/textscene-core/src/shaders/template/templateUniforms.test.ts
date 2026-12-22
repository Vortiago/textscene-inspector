import * as THREE from 'three';
import type { NodeFrame, UniformNode } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import type { StructNode } from '../language/shaderTree.js';
import { parseTemplateStage } from './parseTemplate.js';
import { preprocess } from './preprocess.js';
import type { InterfaceBlockNode } from './templateTree.js';
import { DrawHooks, TemplateUniforms } from './templateUniforms.js';
import { variantLines } from './variant.js';
import { stageLinesOf } from './stages.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** The uniforms of the first block of `text`, with the structs the text declares. */
function uniformsOf(text: string): TemplateUniforms {
  const lines = stageLinesOf(text, 't.glsl');
  const stage = parseTemplateStage('fragment', preprocess(variantLines(lines, NO_DEFINES)));
  const structs = new Map<string, StructNode>();
  for (const declaration of stage.declarations)
    if (declaration.kind === 'struct') structs.set(declaration.name, declaration);
  const block = stage.declarations.find((declaration) => declaration.kind === 'interface block');
  const uniforms = new TemplateUniforms();
  uniforms.block(block as InterfaceBlockNode, (type) => structs.get(type));
  return uniforms;
}

/** The value of the uniform node `name` of `uniforms`. */
const valueOf = (uniforms: TemplateUniforms, name: string) =>
  (uniforms.byName.get(name) as UniformNode<unknown>).value;

describe('TemplateUniforms', () => {
  it('gives each member of a struct member one uniform of its own', () => {
    const uniforms = uniformsOf(
      'struct Fog { vec3 color; float density; };\nlayout(set = 0) uniform B { Fog fog; } b;'
    );
    expect(valueOf(uniforms, 'b.fog.color')).toEqual(new THREE.Vector3());
  });

  it('starts an integer vector at zero', () => {
    const uniforms = uniformsOf('layout(set = 0) uniform B { ivec2 size; } b;');
    expect(valueOf(uniforms, 'b.size')).toEqual(new THREE.Vector2());
  });

  it('reads back the integer vector a binding writes', () => {
    const uniforms = uniformsOf('layout(set = 0) uniform B { uvec4 lights; } b;');
    (uniforms.byName.get('b.lights') as { value: unknown }).value = new THREE.Vector4(256, 1, 2, 3);
    expect(valueOf(uniforms, 'b.lights')).toEqual(new THREE.Vector4(256, 1, 2, 3));
  });

  it('starts a two-column matrix at zero', () => {
    const matrix = valueOf(uniformsOf('layout(set = 0) uniform B { mat2 m; } b;'), 'b.m') as THREE.Matrix2;
    expect(matrix.elements).toEqual([0, 0, 0, 0]);
  });

  it("gives a block member's uniform as a node a stage builds, not as the member's writer", () => {
    const uniforms = uniformsOf(
      'struct D { vec2 viewport_size; };\nlayout(set = 0) uniform B { D data; } b;'
    );
    expect(uniforms.uniformOf('b.data.viewport_size', 'vec2')).toHaveProperty('isNode', true);
  });
});

describe('DrawHooks', () => {
  it('runs its hooks once a draw of one frame, and again for the same draw number of another renderer', () => {
    const hooks = new DrawHooks();
    const hook = vi.fn();
    hooks.add(hook);
    const [first, second] = [{ renderId: 1 }, { renderId: 1 }] as unknown as NodeFrame[];

    hooks.run(first!);
    hooks.run(first!);
    hooks.run(second!);

    expect(hook).toHaveBeenCalledTimes(2);
  });

  it('runs the hooks before one that draws the same program again, and none of them for a second block', () => {
    const hooks = new DrawHooks();
    const frame = { renderId: 1 } as NodeFrame;
    let written = 0;
    hooks.add(({ renderId }) => (written = renderId));
    const rendering = vi.fn(() => {
      if (frame.renderId === 2) return;
      frame.renderId = 2;
      hooks.run(frame);
      frame.renderId = 1;
    });
    hooks.add(rendering);

    hooks.run(frame);
    hooks.run(frame);

    expect(written).toBe(1);
    expect(rendering).toHaveBeenCalledTimes(2);
  });

  it('keeps the values of a hook before two that render (edge case)', () => {
    const hooks = new DrawHooks();
    const frame = { renderId: 1 } as NodeFrame;
    let written = 0;
    const render = () => {
      if (frame.renderId === 2) return;
      frame.renderId = 2;
      hooks.run(frame);
      frame.renderId = 1;
    };
    for (const hook of [({ renderId }: NodeFrame) => void (written = renderId), render, () => render()])
      hooks.add(hook);

    hooks.run(frame);

    expect(written).toBe(1);
  });
});
