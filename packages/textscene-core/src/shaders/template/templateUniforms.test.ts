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

  /** Hooks of a frame with a render that draws their program once more, and is no draw inside itself. */
  function hooksOfAFrame() {
    const hooks = new DrawHooks();
    const frame = { renderId: 1 } as NodeFrame;
    let isInside = false;
    const render = vi.fn(() => {
      if (isInside) return;
      isInside = true;
      frame.renderId += 1;
      hooks.run(frame);
      frame.renderId += 1;
      isInside = false;
    });
    return { hooks, frame, render, place: () => (isInside ? 'inner' : 'outer') };
  }

  it('runs the hooks before one that draws the same program again, and none of them for a second block', () => {
    const { hooks, frame, render, place } = hooksOfAFrame();
    let written = '';
    const write = vi.fn(() => (written = place()));
    for (const hook of [write, render]) hooks.add(hook);

    hooks.run(frame);
    hooks.run(frame);

    expect(written).toBe('outer');
    expect(write).toHaveBeenCalledTimes(3);
  });

  it('renders once for each of several hooks that render, and keeps the values before them', () => {
    const { hooks, frame, render, place } = hooksOfAFrame();
    let written = '';
    const renders = [0, 0, 0];
    hooks.add(() => (written = place()));
    renders.forEach((_, index) =>
      hooks.add(() => {
        if (place() === 'outer') renders[index]! += 1;
        render();
      })
    );

    hooks.run(frame);

    expect({ written, renders }).toEqual({ written: 'outer', renders: [1, 1, 1] });
  });

  it('keeps what a hook writes of a render before it, as the target of a later hook draws with it too', () => {
    const { hooks, frame, render, place } = hooksOfAFrame();
    let matrix = '';
    let mirrorMatrix = '';
    hooks.add(() => {
      if (place() === 'outer') mirrorMatrix = 'first mirror';
      render();
    });
    hooks.add(() => (matrix = place() === 'outer' ? mirrorMatrix : 'inner'));
    hooks.add(render);

    hooks.run(frame);

    expect(matrix).toBe('first mirror');
  });

  it('runs every hook of a program with more than 32, the first of which renders', () => {
    const { hooks, frame, render } = hooksOfAFrame();
    hooks.add(render);
    const others = Array.from({ length: 32 }, () => vi.fn());
    for (const hook of others) hooks.add(hook);

    hooks.run(frame);

    expect(others.map((hook) => hook.mock.calls.length)).toEqual(Array(32).fill(2));
  });

  it('runs the hooks again before one that renders only at its second run (edge case)', () => {
    const { hooks, frame, render, place } = hooksOfAFrame();
    let written = '';
    let runsOfLate = 0;
    hooks.add(() => (written = place()));
    hooks.add(() => {
      if (place() === 'outer' && ++runsOfLate === 2) render();
    });
    hooks.add(render);

    hooks.run(frame);

    expect({ written, runsOfLate }).toEqual({ written: 'outer', runsOfLate: 2 });
  });
});
