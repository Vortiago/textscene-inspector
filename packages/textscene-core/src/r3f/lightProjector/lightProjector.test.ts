import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

const MAX_TEXTURE_SIZE = 4096;

function dataTexture(size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(size * size * 4).fill(255), size, size);
  texture.needsUpdate = true;
  return texture;
}

/** Fresh modules, since the decal atlas lives as long as its module. */
async function freshProjector() {
  vi.resetModules();
  const atlas = await import('../../nodes/3d/decal/decalAtlas.js');
  const projector = await import('./lightProjector.js');
  return { atlas, projector };
}

function lightWith(userData: Record<string, unknown>): THREE.Light {
  const light = new THREE.SpotLight();
  Object.assign(light.userData, userData);
  return light;
}

describe('lightProjectorUserData', () => {
  it('carries nothing for a light with no projector', async () => {
    const { projector } = await freshProjector();

    expect(projector.lightProjectorUserData(null)).toEqual({});
  });
});

describe('lightProjectorRect', () => {
  it('gives the rect of a projector the decal atlas holds', async () => {
    const { atlas, projector } = await freshProjector();
    const texture = dataTexture(64);
    atlas.holdDecalTexture(texture);
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);

    const rect = projector.lightProjectorRect(lightWith(projector.lightProjectorUserData(texture)));

    expect(rect?.z).toBeGreaterThan(0);
  });

  it('gives nothing for a projector the decal atlas does not hold', async () => {
    const { projector } = await freshProjector();
    const light = lightWith(projector.lightProjectorUserData(dataTexture(64)));

    expect(projector.lightProjectorRect(light)).toBeUndefined();
  });

  it('gives nothing for a light with no projector', async () => {
    const { projector } = await freshProjector();

    expect(projector.lightProjectorRect(new THREE.SpotLight())).toBeUndefined();
  });
});
