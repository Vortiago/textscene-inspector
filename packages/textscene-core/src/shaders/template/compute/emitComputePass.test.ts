import { describe, expect, it, vi } from 'vitest';
import { texture } from 'three/tsl';
import * as THREE from 'three';
import type { Node, TextureNode } from 'three/webgpu';
import { generatedFragmentShader, generatedMaterialProgram } from '../../generatedShader.testkit.js';
import { computePasses } from './computePasses.js';
import { ownTemplateStage } from '../link.js';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { variantLines } from '../variant.js';
import { disposeDraw, emitComputePass, UnemittedCallError } from './emitComputePass.js';

/** The draw of the downsampler's one pass, with its fragment shader built. */
function downsampler() {
  const [pass] = computePasses(ownTemplateStage('effects/octmap_downsampler.glsl', 'compute', ''));
  const draw = emitComputePass(pass!);
  const shader = generatedFragmentShader(
    (draw.mesh.material as unknown as { fragmentNode: Node }).fragmentNode
  );
  return { draw, shader };
}

describe('emitComputePass', () => {
  it("binds the downsampler's combined sampler and push constants by their template names", () => {
    const { draw } = downsampler();
    expect([...draw.textures.keys()]).toEqual(['source_octmap']);
    expect([...draw.uniforms.keys()]).toEqual(expect.arrayContaining(['params.border_size', 'params.size']));
  });

  it('reads a texture the caller gives in place of a node of its own, and leaves its rows as given', () => {
    const [pass] = computePasses(ownTemplateStage('effects/octmap_downsampler.glsl', 'compute', ''));
    const given = texture(new THREE.Texture()) as unknown as TextureNode;
    const flip = (given as unknown as { _flipYUniform: unknown })._flipYUniform;
    const draw = emitComputePass(pass!, undefined, {}, new Map([['source_octmap', given]]));
    expect(draw.textures.get('source_octmap')).toBe(given);
    expect((given as unknown as { _flipYUniform: unknown })._flipYUniform).toBe(flip);
  });

  it('draws every texel of its target until a caller sets the dispatch', () => {
    const groups = downsampler().draw.uniforms.get('gl_NumWorkGroups') as { value: THREE.Vector3 };
    expect(groups.value.toArray()).toEqual([65535, 65535, 65535]);
  });

  it('draws a scatter pass from gl_VertexID, holding no vertex buffer that grows with the dispatch', () => {
    const stage = ownTemplateStage('effects/copy.glsl', 'compute', '#define MODE_SIMPLE_COPY_DEPTH\n');
    const draw = emitComputePass(computePasses(stage)[0]!);
    draw.dispatch!([65535 * 1024, 1, 1]);
    expect(draw.mesh.geometry.getAttribute('position')).toBeUndefined();
    expect(draw.mesh.geometry.drawRange.count).toBe(65535 * 1024);
  });

  it('discards a fragment whose invocation stores nothing', () => {
    expect(downsampler().shader).toContain('discard');
  });

  it("reads a render target's rows in the order a pass stores them, without three's WebGL flip", () => {
    const { draw } = downsampler();
    const source = draw.textures.get('source_octmap') as unknown as {
      _flipYUniform: { value: boolean; updateType: string };
    };

    expect([source._flipYUniform.value, source._flipYUniform.updateType]).toEqual([false, 'none']);
  });

  it("reads the fragment's row from gl_FragCoord, so the pass reads no renderer uniform group", () => {
    const { shader } = downsampler();
    expect(shader).not.toContain('uniform render {');
  });

  it('places its triangle from gl_VertexID, so its program reads no attribute', () => {
    const { draw } = downsampler();
    expect(generatedMaterialProgram(draw.mesh.material).vertex).not.toMatch(/\bin vec3 position;/);
  });

  it("takes the invocation's z from the layer an each-layer pass draws, as the fog's copy stores a volume", () => {
    const [pass] = computePasses(
      ownTemplateStage('environment/volumetric_fog_process.glsl', 'compute', '\n#define MODE_COPY\n')
    );
    const draw = emitComputePass(pass!);
    const shader = generatedFragmentShader(
      (draw.mesh.material as unknown as { fragmentNode: Node }).fragmentNode
    );
    expect(draw.uniforms.has('compute_layer')).toBe(true);
    expect(shader).toMatch(/uvec3\( uint\( gl_FragCoord\.x \), uint\( gl_FragCoord\.y \), uint\( \w+ \) \)/);
  });

  it("reads an integer image through an isampler2D, as the canvas SDF's jump flood does", () => {
    const [pass] = computePasses(ownTemplateStage('canvas_sdf.glsl', 'compute', '\n#define MODE_PROCESS\n'));
    const draw = emitComputePass(pass!);
    const shader = generatedFragmentShader(
      (draw.mesh.material as unknown as { fragmentNode: Node }).fragmentNode
    );
    expect(shader).toContain('uniform isampler2D');
  });

  it("bounds a scatter's points without walking each point of its dispatch", () => {
    const [pass] = computePasses(ownTemplateStage('effects/octmap_filter.glsl', 'compute', ''));
    const draw = emitComputePass(pass!);
    draw.dispatch!([256, 256, 6]);
    const walk = vi.spyOn(THREE.BufferGeometry.prototype, 'computeBoundingSphere');
    const sphere = draw.mesh.geometry.boundingSphere;
    walk.mockRestore();
    expect(walk).not.toHaveBeenCalled();
    expect(sphere?.radius).toBe(Infinity);
  });
});

describe('disposeDraw', () => {
  it("disposes the draw's geometry and material, which hold its GPU buffers and program", () => {
    const { draw } = downsampler();
    const geometry = vi.spyOn(draw.mesh.geometry, 'dispose');
    const material = vi.spyOn(draw.mesh.material, 'dispose');

    disposeDraw(draw);

    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
  });
});

describe('UnemittedCallError', () => {
  const UNEMITTED_STATEMENT = 'int packed = packInt2x16(i16vec2(1));';
  const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

  /** The pass of a compute stage whose `main` runs `statement` and stores one texel. */
  function passRunning(statement: string) {
    const text = [
      'layout(local_size_x = 8, local_size_y = 8) in;',
      'layout(rgba16f) uniform restrict writeonly image2D target;',
      `void main() {\n${statement}\nimageStore(target, ivec2(gl_GlobalInvocationID.xy), vec4(1.0));\n}`,
    ].join('\n');
    const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
    return computePasses(parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES))))[0]!;
  }

  it('is thrown for a built-in call that three has no node for', () => {
    expect(() => emitComputePass(passRunning(UNEMITTED_STATEMENT))).toThrow(UnemittedCallError);
  });

  it('names the call and keeps it as a field', () => {
    let caught: unknown;
    try {
      emitComputePass(passRunning(UNEMITTED_STATEMENT));
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({
      call: 'packInt2x16',
      message: 'a call to packInt2x16, which the WebGL2 passes do not emit',
    });
  });

  it('is not thrown for a pass whose calls all have nodes', () => {
    expect(() => emitComputePass(passRunning('float x = sin(1.0);'))).not.toThrow();
  });
});
