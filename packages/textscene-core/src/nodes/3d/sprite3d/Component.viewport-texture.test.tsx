import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useEffect } from 'react';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ViewportTextureProvider } from '../../../r3f/contexts/ViewportTextureContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { useProjectSettings } from '../../../r3f/contexts/ProjectSettingsContext';
import { withProject } from '../../../r3f/testing/ProjectFixture';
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

function SettledProbe({ onSettled }: { onSettled: () => void }) {
  const { isSettled } = useProjectSettings();
  useEffect(() => {
    if (isSettled) onSettled();
  }, [isSettled, onSettled]);
  return null;
}

async function mountUnder(method: string) {
  const ProjectFixture = withProject(`[rendering]\nrenderer/rendering_method="${method}"\n`);
  const rawProperties = { texture: 'SubResource("View")' };
  const properties = parseSprite3D(heading('Sprite3D', { name: 'S' }), rawProperties);
  const onSettled = vi.fn();
  const renderer = await ReactThreeTestRenderer.create(
    <ProjectFixture>
      <SettledProbe onSettled={onSettled} />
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
  await vi.waitFor(() => expect(onSettled).toHaveBeenCalled());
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
