import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { WebGLRenderer } from 'three';
import { describe, expect, it, vi } from 'vitest';
import '../sceneLiveTree.js';
import { openScene } from '../../scene/openScene.js';
import { variant } from '../../scene/variant.js';
import { nodeInstanceUniformsOf } from '../../shaders/uniforms/nodeInstanceUniforms.js';
import { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues.js';
import type { TranspiledUniform } from '../../shaders/uniforms/transpiledUniform.js';
import { HierarchyProvider } from '../contexts/HierarchyContext.js';
import { drawnInstanceDefault } from './drawnDefaults.js';
import { useInstanceMaterial } from './useInstanceMaterial.js';

const PARAMETER = 'instance_shader_parameters/phase';

// A draw receives the translator's declarations. Parsing shader text belongs to the shader module.
function parameters(value?: number) {
  const declaration = {
    name: 'phase',
    type: 'float',
    instanceIndex: 0,
    scope: value === undefined ? 'local' : 'instance',
    defaultValue: [value ?? 0],
  };
  return new Map([['phase', { declaration } as unknown as TranspiledUniform]]);
}

function fixture(type: string) {
  const source = `[gd_scene format=3]
[node name="Main" type="Node"]
[node name="Shape" type="${type}" parent="."]
`;
  const scene = openScene({ source, provider: { loadResource: async () => null } });
  const context = {};
  const gl = { getContext: () => context } as unknown as WebGLRenderer;
  const bind = vi.fn(nodeInstanceUniformsOf);
  const module = { nodeInstanceUniformsOf: bind };
  const invalidate = vi.fn();
  const values = new NodeInstanceValues({ bufferSize: 8192, globals: [], linearisesInstanceColours: true });
  function Draw({ params, path }: { params: ReturnType<typeof parameters>; path: string | null }) {
    useInstanceMaterial(module, values, path, params, gl, invalidate);
    return null;
  }
  function view(phase?: number, path: string | null = 'Main/Shape', params = parameters(phase)) {
    const hierarchy = { sceneGraph: scene.parse().sceneGraph, panelId: 'preview', scene };
    return (
      <HierarchyProvider value={hierarchy}>
        <Draw path={path} params={params} />
      </HierarchyProvider>
    );
  }
  return { scene, view, source, bind, invalidate, values };
}

describe('useInstanceMaterial', () => {
  it('moves unchanged declarations between parses without rebinding the material', async () => {
    const { scene, view, source, bind, invalidate } = fixture('ColorRect');
    const params = parameters(0.375);
    const previous = scene.parse().sceneGraph!;
    const draw = await ReactThreeTestRenderer.create(view(undefined, 'Main/Shape', params));
    expect(await scene.getNode('Shape').get(PARAMETER)).toBe(0.375);
    scene.setSource(source + '\n');
    await draw.update(view(undefined, 'Main/Shape', params));
    expect(drawnInstanceDefault(previous, 'Main/Shape', 'phase')).toBeUndefined();
    expect(await scene.getNode('Shape').get(PARAMETER)).toBe(0.375);
    expect(bind).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
    await draw.unmount();
    expect(await scene.getNode('Shape').get(PARAMETER)).toEqual(variant('null'));
    scene.dispose();
  });

  it.each(['MeshInstance3D', 'ColorRect'])(
    'reads current %s declarations through the scene',
    async (type) => {
      const { scene, view, source, bind, invalidate, values } = fixture(type);
      const node = scene.getNode('Shape');
      const nil = variant('null');
      const renderer = await ReactThreeTestRenderer.create(view());
      expect(bind).not.toHaveBeenCalled();
      expect(invalidate).not.toHaveBeenCalled();
      expect(values.uniforms).toBeNull();
      expect(await node.get(PARAMETER)).toEqual(nil);

      await renderer.update(view(0.375));
      expect(bind).toHaveBeenCalledTimes(1);
      expect(await node.get(PARAMETER)).toBe(0.375);
      expect(await node.call('get_instance_shader_parameter', 'phase')).toBe(0.375);
      await node.set(PARAMETER, 0.75);
      expect(await node.call('get_instance_shader_parameter', 'phase')).toBe(0.75);
      await node.call('set_instance_shader_parameter', 'phase', nil);
      expect(await node.get(PARAMETER)).toBe(0.375);

      await renderer.update(view(0.625));
      expect(await node.get(PARAMETER)).toBe(0.625);
      await renderer.update(view());
      expect(await node.get(PARAMETER)).toEqual(nil);
      expect(values.location).toBe(-1);

      await renderer.update(view(0.125));
      scene.setSource(source + '\n');
      const replacement = scene.getNode('Shape');
      expect(await replacement.get(PARAMETER)).toEqual(nil);
      await renderer.update(view(0.875));
      expect(await replacement.get(PARAMETER)).toBe(0.875);
      await renderer.unmount();
      expect(await replacement.get(PARAMETER)).toEqual(nil);
      scene.dispose();
    }
  );

  it('keeps the other draw registered while a shared material leaves', async () => {
    const { view, scene } = fixture('MeshInstance3D');
    const first = await ReactThreeTestRenderer.create(view(0.25));
    const second = await ReactThreeTestRenderer.create(view(0.25));
    await first.unmount();
    expect(await scene.getNode('Shape').get(PARAMETER)).toBe(0.25);
    await second.unmount();
    expect(await scene.getNode('Shape').get(PARAMETER)).toEqual(variant('null'));
    scene.dispose();
  });

  it("does not expose a generated canvas item's slots on its parent", async () => {
    const { view, scene, values } = fixture('ColorRect');
    const draw = await ReactThreeTestRenderer.create(view(0.5, null));
    expect(values.location).toBeGreaterThanOrEqual(0);
    expect(await scene.getNode('Shape').get(PARAMETER)).toEqual(variant('null'));
    await draw.unmount();
    scene.dispose();
  });
});
