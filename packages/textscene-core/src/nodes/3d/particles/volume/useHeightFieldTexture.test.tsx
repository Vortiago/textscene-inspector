import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree, type RootState } from '@react-three/fiber';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { heading } from '../../../../parser/testing/parserKit';
import { cameraCullMask } from '../../../../r3f/visualLayers';
import type { HeightFieldProperties } from './types';
import { useHeightFieldTexture } from './useHeightFieldTexture';
import '../../../../parser/TscnParser';
import { readsLight } from '../../../../shaders/pipeline/unlitMaterials';
import { FIRST_OPAQUE_STEP } from '../../../../godot/rendering/forwardClustered.js';
import { createFirstOpaqueSentinel } from '../../../../shaders/pipeline/opaqueSentinel';

const TYPE = 'GPUParticlesCollisionHeightField3D';
const TRANSFORM = identityTransform3D();

function heightField(): HeightFieldProperties {
  const parser = nodeRegistry.getRegistration(TYPE)!.parser;
  return parser(heading(TYPE, { name: 'Field' }), {}) as HeightFieldProperties;
}

afterEach(() => vi.restoreAllMocks());

async function advance(renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>, frames: number) {
  await ReactThreeTestRenderer.act(() => renderer.advanceFrames(frames, 1 / 60));
}

function Probe({ properties, textures }: { properties: HeightFieldProperties; textures: THREE.Texture[] }) {
  const texture = useHeightFieldTexture(properties, TRANSFORM);
  if (texture && textures.at(-1) !== texture) textures.push(texture);
  return null;
}

function ViewProbe({ onView }: { onView: (view: RootState) => void }) {
  onView(useThree());
  return null;
}

describe('useHeightFieldTexture', () => {
  it('draws again when a mesh joins the scene', async () => {
    const textures: THREE.Texture[] = [];
    const properties = heightField();
    const renderer = await ReactThreeTestRenderer.create(
      <Probe properties={properties} textures={textures} />
    );
    await advance(renderer, 2);
    expect(textures).toHaveLength(1);

    await ReactThreeTestRenderer.act(async () => {
      renderer.scene.instance.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    });
    await advance(renderer, 2);

    expect(textures).toHaveLength(2);
  });

  it('draws through a camera that draws the layers of heightfield_mask', async () => {
    let view!: RootState;
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <ViewProbe onView={(found) => (view = found)} />
        <Probe properties={{ ...heightField(), heightfieldMask: 6 }} textures={[]} />
      </>
    );
    const render = vi.spyOn(view.gl, 'render');
    await advance(renderer, 2);

    expect(render.mock.calls.map(([, camera]) => cameraCullMask(camera as THREE.Camera))).toContain(6);
  });

  it('draws with a material that reads no light, so its render draws no shadow map', async () => {
    let view!: RootState;
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <ViewProbe onView={(found) => (view = found)} />
        <Probe properties={heightField()} textures={[]} />
      </>
    );
    const drawnLit: (boolean | null)[] = [];
    vi.spyOn(view.gl, 'render').mockImplementation((scene) => {
      const { overrideMaterial } = scene as THREE.Scene;
      drawnLit.push(overrideMaterial && readsLight(overrideMaterial));
    });
    await advance(renderer, 2);

    expect(drawnLit).toContain(false);
    expect(drawnLit).not.toContain(true);
  });

  it('keeps its texture while the scene holds the same meshes', async () => {
    const textures: THREE.Texture[] = [];
    const renderer = await ReactThreeTestRenderer.create(
      <Probe properties={heightField()} textures={textures} />
    );
    await advance(renderer, 4);

    expect(textures).toHaveLength(1);
  });

  it('keeps its texture when a pass of the renderer joins the scene, which is no object of Godot', async () => {
    const textures: THREE.Texture[] = [];
    const renderer = await ReactThreeTestRenderer.create(
      <Probe properties={heightField()} textures={textures} />
    );
    await advance(renderer, 2);

    await ReactThreeTestRenderer.act(async () => {
      renderer.scene.instance.add(
        createFirstOpaqueSentinel('Pass', FIRST_OPAQUE_STEP.depthPrepass, () => {})
      );
    });
    await advance(renderer, 2);

    expect(textures).toHaveLength(1);
  });

  it('draws the field again after a draw that throws, whose target it frees', async () => {
    const textures: THREE.Texture[] = [];
    const properties = heightField();
    let view!: RootState;
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <ViewProbe onView={(found) => (view = found)} />
        <Probe properties={properties} textures={textures} />
      </>
    );
    const freed = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
    vi.spyOn(view.gl, 'render').mockImplementationOnce(() => {
      throw new Error('context lost');
    });
    expect(() => view.advance(1)).toThrow('context lost');
    expect(freed).toHaveBeenCalledOnce();

    await advance(renderer, 2);

    expect(textures).toHaveLength(1);
  });
});
