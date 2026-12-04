import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { heading } from '../../../../parser/testing/parserKit';
import type { HeightFieldProperties } from './types';
import { heightFieldSize, useHeightFieldTexture } from './useHeightFieldTexture';
import '../../../../parser/TscnParser';

const TYPE = 'GPUParticlesCollisionHeightField3D';
const TRANSFORM = identityTransform3D();

function heightField(): HeightFieldProperties {
  const parser = nodeRegistry.getRegistration(TYPE)!.parser;
  return parser(heading(TYPE, { name: 'Field' }), {}) as HeightFieldProperties;
}

async function advance(renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>, frames: number) {
  await ReactThreeTestRenderer.act(() => renderer.advanceFrames(frames, 1 / 60));
}

function Probe({ properties, textures }: { properties: HeightFieldProperties; textures: THREE.Texture[] }) {
  const texture = useHeightFieldTexture(properties, TRANSFORM);
  if (texture && textures.at(-1) !== texture) textures.push(texture);
  return null;
}

describe('heightFieldSize', () => {
  it('gives the longer side every texel of the resolution', () => {
    expect(heightFieldSize({ x: 4, z: 2 }, 0)).toEqual([256, 128]);
  });

  it('gives the depth every texel when it is the longer side', () => {
    expect(heightFieldSize({ x: 2, z: 8 }, 0)).toEqual([64, 256]);
  });

  it('gives a square field the same texels on both sides', () => {
    expect(heightFieldSize({ x: 3, z: 3 }, 0)).toEqual([256, 256]);
  });
});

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

  it('keeps its texture while the scene holds the same meshes', async () => {
    const textures: THREE.Texture[] = [];
    const renderer = await ReactThreeTestRenderer.create(
      <Probe properties={heightField()} textures={textures} />
    );
    await advance(renderer, 4);

    expect(textures).toHaveLength(1);
  });
});
