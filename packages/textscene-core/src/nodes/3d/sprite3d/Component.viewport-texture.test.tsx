import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ViewportTextureProvider } from '../../../r3f/contexts/ViewportTextureContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { withSettledProject } from '../../../r3f/testing/ProjectFixture';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { ViewportTexturePublisher, viewportEntry } from '../../../r3f/testing/ViewportTexturePublisher';
import { heading } from '../../../parser/testing/parserKit';
import { subResource } from '../../../testing/subResource';
import { findMesh } from '../testing/reactThreeTestInstance';
import { sampledTexture, untilTranslated } from '../testing/translatedMaterial';
import { parseSprite3D } from './parser';
import './index.r3f';

const Sprite3D = registeredComponent('Sprite3D');

const view = (name: string) => {
  const { texture } = new THREE.WebGLRenderTarget(8, 8);
  texture.name = name;
  return { texture, retain: () => () => {} };
};

const ENTRY = viewportEntry(
  new THREE.Texture(),
  { x: 8, y: 8 },
  { plain: view('plain'), decoding: view('decoding') }
);

async function mountUnder(method: string) {
  const { ProjectFixture, untilSettled } = withSettledProject(
    `[rendering]\nrenderer/rendering_method="${method}"\n`
  );
  const rawProperties = { texture: 'SubResource("View")' };
  const properties = parseSprite3D(heading('Sprite3D', { name: 'S' }), rawProperties);
  const renderer = await ReactThreeTestRenderer.create(
    <ProjectFixture>
      <SceneResourcesProvider
        internalResources={[subResource('ViewportTexture', 'View', { viewport_path: 'NodePath("View")' })]}
      >
        <ViewportTextureProvider>
          <ViewportTexturePublisher path="Root/View" entry={ENTRY} />
          <NodePathProvider path="Root/S">
            <Sprite3D node={{ rawProperties, name: 'S', type: 'Sprite3D', children: [], properties }} />
          </NodePathProvider>
        </ViewportTextureProvider>
      </SceneResourcesProvider>
    </ProjectFixture>
  );
  await untilSettled();
  return untilTranslated(findMesh(renderer.scene));
}

describe('Sprite3D sampling a ViewportTexture', () => {
  it.each([
    ['forward_plus', 'decoding'],
    ['mobile', 'decoding'],
    ['gl_compatibility', 'plain'],
  ] as const)('under %s reads the %s view', async (method, name) => {
    const mesh = await mountUnder(method);
    await vi.waitFor(() =>
      expect(sampledTexture(mesh.material as THREE.Material, 'texture_albedo')?.name).toBe(name)
    );
  });
});
