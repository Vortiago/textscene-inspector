import { renderHook } from '@testing-library/react';
import { setup as animatedPair } from '../../resources/textures/animatedtexture/animatedTexture.testkit';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decalAtlasRect, updateDecalAtlas } from '../../nodes/3d/decal/decalAtlas';
import type { CanvasLightView } from '../canvasShader/targetView';
import type { DirectionalLightTerm, LightTerm, PointLightTerm } from './CanvasLight2D';
import { useLightRowSource, type OwnedLightRow } from './lightRows';

const SHADOW = {
  enabled: false,
  itemCullMask: 1,
  color: { r: 0, g: 0, b: 0, a: 0 },
  filter: 0,
  filterSmooth: 0,
} as const;

const BASE = {
  color: { r: 1, g: 0.5, b: 0.25, a: 1 },
  energy: 2,
  blendMode: 0,
  height: 0,
  shadow: SHADOW,
} as const;

const cookie = () => new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);

const pointTerm = (texture = cookie()): PointLightTerm => ({
  ...BASE,
  kind: 'point',
  cookie: texture,
  textureScale: 1,
  offset: { x: 0, y: 0 },
  itemCullMask: 1,
  zMin: -4096,
  zMax: 4096,
  layerMin: 0,
  layerMax: 0,
});

const directionalTerm = (energy = 2): DirectionalLightTerm => ({
  ...BASE,
  energy,
  kind: 'directional',
  maxDistance: 10000,
  layerMin: 0,
  layerMax: 0,
});

const VIEW: CanvasLightView = {
  camera: new THREE.OrthographicCamera(-32, 32, 16, -16),
  size: { width: 64, height: 32 },
  canvasTransform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
};

function ownedRow(term: LightTerm): OwnedLightRow {
  return renderHook(() => useLightRowSource(term)).result.current;
}

function mountedRow(term: LightTerm, at = new THREE.Vector3()): OwnedLightRow {
  const source = ownedRow(term);
  const origin = new THREE.Object3D();
  origin.position.copy(at);
  origin.updateMatrixWorld();
  source.setOrigin(origin);
  return source;
}

describe('the row of a light term', () => {
  it('lists no row before its origin mounts', () => {
    expect(ownedRow(directionalTerm()).listedRow(VIEW, null)).toBeNull();
  });

  it("lists the light's row once its origin mounts", () => {
    expect(mountedRow(directionalTerm(3)).listedRow(VIEW, null)?.color.a).toBe(3);
  });

  it('hands the same row while nothing it reads moved', () => {
    const source = mountedRow(pointTerm());
    expect(source.listedRow(VIEW, null)).toBe(source.listedRow(VIEW, null));
  });

  it('builds the row again from a new term', () => {
    const source = mountedRow(directionalTerm(2));
    source.listedRow(VIEW, null);
    source.term = directionalTerm(3);
    expect(source.listedRow(VIEW, null)?.color.a).toBe(3);
  });

  it('builds the row again once the light moves', () => {
    const origin = new THREE.Object3D();
    const source = ownedRow(pointTerm());
    source.setOrigin(origin);
    const first = source.listedRow(VIEW, null);
    origin.position.x = 4;
    origin.updateMatrixWorld();
    expect(source.listedRow(VIEW, null)).not.toBe(first);
  });

  it('lists no row for a point light whose texture rect misses the viewport, as Godot culls it', () => {
    expect(mountedRow(pointTerm(), new THREE.Vector3(1000, 0, 0)).listedRow(VIEW, null)).toBeNull();
  });

  it('reads one live texture size for clipping, the row key and the shader transform', () => {
    const texture = cookie();
    const image = texture.image;
    const source = mountedRow(pointTerm(texture));
    let reads = 0;
    Object.defineProperty(texture, 'image', {
      get() {
        reads++;
        return image;
      },
    });
    const first = source.listedRow(VIEW, null);
    expect(reads).toBe(1);
    expect(first?.textureMatrix.a).toBe(1 / 8);
    expect(source.listedRow(VIEW, null)).toBe(first);
    expect(reads).toBe(2);

    image.width = 16;
    const next = source.listedRow(VIEW, null);
    expect(reads).toBe(3);
    expect(next?.textureMatrix.a).toBe(1 / 16);
    expect(first?.textureMatrix.a).toBe(1 / 8);
  });

  it('culls the row and shadow again when the same texture changes its width', () => {
    const texture = cookie();
    const term = { ...pointTerm(texture), shadow: { ...SHADOW, enabled: true } };
    const source = mountedRow(term, new THREE.Vector3(40, 0, 0));
    expect(source.listedRow(VIEW, null)).toBeNull();
    texture.image.width = 32;
    expect(source.shadowedLight(VIEW)).toMatchObject({ kind: 'point', radius: Math.fround(Math.sqrt(1040)) });
    expect(source.listedRow(VIEW, null)?.textureMatrix.a).toBe(1 / 32);
    texture.image.width = 8;
    expect(source.shadowedLight(VIEW)).toBeNull();
    expect(source.listedRow(VIEW, null)).toBeNull();
  });

  it('builds the row again once an AnimatedTexture shows a frame of another size', () => {
    const { players, player, gl, green } = animatedPair();
    const release = players.retain(player, { drawBase: false });
    try {
      const source = mountedRow({ ...pointTerm(), animated: player });
      players.draw(gl, 1, true);
      const first = source.listedRow(VIEW, null);
      expect(first?.textureMatrix.a).toBe(1);
      players.draw(gl, 0.3, true);
      expect(source.listedRow(VIEW, null)?.textureMatrix.a).toBe(0.5);
      green.rid.image = { width: 2, height: 4, data: new Uint8Array(32) };
      expect(source.listedRow(VIEW, null)?.textureMatrix.d).toBe(-1);
      green.rid.needsUpdate = true;
      players.draw(gl, 0, true);
      expect(source.listedRow(VIEW, null)?.textureMatrix.d).toBe(-0.25);
      expect(first?.textureMatrix.a).toBe(1);
      expect(first?.textureMatrix.d).toBe(-1);
    } finally {
      release();
    }
  });

  it('uses the clipped transform for in-place scale and offset edits', () => {
    const term = pointTerm();
    const source = mountedRow(term);
    const first = source.listedRow(VIEW, null);
    term.textureScale = 2;
    const doubled = source.listedRow(VIEW, null);
    expect(doubled?.textureMatrix.a).toBe(1 / 16);
    term.offset = { x: 4, y: 0 };
    const moved = source.listedRow(VIEW, null);
    expect(moved?.textureMatrix.tx).toBe(doubled!.textureMatrix.tx - 0.25);
    expect(first?.textureMatrix.a).toBe(1 / 8);
    expect(source.listedRow(VIEW, null)).toBe(moved);
  });

  it('lists no row for a point light whose texture lies wholly past the target', () => {
    expect(mountedRow(pointTerm(), new THREE.Vector3(1000, 0, 0)).listedRow(VIEW, null)).toBeNull();
  });

  it('lists no row for a light under a hidden node, as Godot disables it (light_2d.cpp:59)', () => {
    const source = ownedRow(pointTerm());
    const parent = new THREE.Object3D();
    const origin = new THREE.Object3D();
    parent.add(origin);
    parent.visible = false;
    source.setOrigin(origin);

    expect([source.listedRow(VIEW, null), source.shadowedLight(VIEW)]).toEqual([null, null]);
  });

  it('lists a directional light wherever its node is', () => {
    expect(mountedRow(directionalTerm(), new THREE.Vector3(1000, 0, 0)).listedRow(VIEW, null)).not.toBeNull();
  });
});

describe('useLightRowSource', () => {
  it('keeps one source for the light, holding the last term', () => {
    const { result, rerender } = renderHook(({ term }) => useLightRowSource(term), {
      initialProps: { term: directionalTerm(2) },
    });
    const first = result.current;
    const next = directionalTerm(3);
    rerender({ term: next });
    expect([result.current === first, result.current.term]).toEqual([true, next]);
  });

  it("holds a point light's texture in the light atlas while it lights", () => {
    const texture = cookie();
    const { unmount } = renderHook(() => useLightRowSource(pointTerm(texture)));
    updateDecalAtlas(16384);
    const held = decalAtlasRect(texture) !== undefined;
    unmount();
    expect([held, decalAtlasRect(texture)]).toEqual([true, undefined]);
  });
});
