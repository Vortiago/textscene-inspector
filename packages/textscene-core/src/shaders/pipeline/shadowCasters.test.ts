import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  castCullOf,
  casterScreenNow,
  casterViewportNow,
  drawShadowCaster,
  drawsInGodotRows,
  runCasterOf,
  setPassCast,
  setShadowCaster,
  setSharedShadowMaterial,
  type ShadowCast,
} from './shadowCasters.js';

/** A renderer whose viewport starts at `start` and whose draw reads the caster viewport. */
function viewportRenderer(start: readonly number[]) {
  const seen: (readonly number[] | null)[] = [];
  const state = { viewport: (_viewport: THREE.Vector4) => {} };
  const renderer = {
    state,
    getContext: () => ({ VIEWPORT: 0x0ba2, getParameter: () => Int32Array.from(start) }),
    getRenderTarget: () => ({ width: 4096, height: 2048 }),
    renderBufferDirect: () => seen.push(casterViewportNow()?.toArray() ?? null),
  } as unknown as THREE.WebGLRenderer;
  return { renderer, seen, state };
}

function drawCaster(renderer: THREE.WebGLRenderer): void {
  const caster = new THREE.MeshBasicMaterial();
  const geometry = new THREE.BufferGeometry();
  const group = null as unknown as THREE.GeometryGroup;
  drawShadowCaster(renderer, new THREE.Camera(), geometry, caster, new THREE.Mesh(geometry), group);
}

describe('casterViewportNow', () => {
  it('is the size of the viewport three set before the caster draw', () => {
    const { renderer, seen } = viewportRenderer([0, 0, 4096, 4096]);
    drawCaster(renderer);
    renderer.state.viewport(new THREE.Vector4(2048, 0, 2048, 2048));
    drawCaster(renderer);
    expect(seen).toEqual([
      [4096, 4096],
      [2048, 2048],
    ]);
  });

  it('is null outside a caster draw', () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    drawCaster(renderer);
    expect(casterViewportNow()).toBeNull();
  });
});

describe('casterScreenNow', () => {
  it('is the size of the render target the caster draw fills, as Godot sizes its screen there', () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    let screen: number[] | null = null;
    renderer.renderBufferDirect = () => void (screen = casterScreenNow()?.toArray() ?? null);
    drawCaster(renderer);
    expect(screen).toEqual([4096, 2048]);
  });

  it('is null outside a caster draw', () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    drawCaster(renderer);
    expect(casterScreenNow()).toBeNull();
  });
});

describe('castCullOf', () => {
  const MIRRORED: ShadowCast = { atlasColour: 'bytes', paraboloidSide: -1, usesPancake: false };

  afterEach(() => setPassCast(null));

  it("keeps the material's shadow side, else its side", () => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    const ownSide = castCullOf(material);
    material.shadowSide = THREE.BackSide;
    expect([ownSide, castCullOf(material)]).toEqual([THREE.FrontSide, THREE.BackSide]);
  });

  it('turns the face over in the pass that mirrors z, and leaves both faces', () => {
    setPassCast(MIRRORED);
    const front = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    const both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    expect([castCullOf(front), castCullOf(both)]).toEqual([THREE.BackSide, THREE.DoubleSide]);
  });
});

describe('drawsInGodotRows', () => {
  /** A camera whose clip y is turned, as a render in Godot's rows turns it. */
  function godotRowsCamera(): THREE.Camera {
    const camera = new THREE.PerspectiveCamera();
    camera.projectionMatrix.elements[5] = -camera.projectionMatrix.elements[5]!;
    return camera;
  }

  it("is true for a draw through a camera in Godot's rows", () => {
    expect(drawsInGodotRows(godotRowsCamera())).toBe(true);
  });

  it("reads the light's camera in a caster draw, not the outer render's camera in Godot's rows", () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    let drawsGodotRows: boolean | null = null;
    renderer.renderBufferDirect = () => void (drawsGodotRows = drawsInGodotRows(godotRowsCamera()));
    drawCaster(renderer);

    expect(drawsGodotRows).toBe(false);
  });
});

describe('runCasterOf', () => {
  const CAST: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: false };

  function surfaceWithCaster(drawsOwnDepth: boolean) {
    const material = new THREE.MeshBasicMaterial();
    const caster = new THREE.MeshBasicMaterial();
    setShadowCaster(material, { casterOf: () => caster, drawsOwnDepth });
    return { material, caster };
  }

  it("draws a sharing surface's run with the shared material's caster", () => {
    const surface = surfaceWithCaster(false);
    const shared = surfaceWithCaster(false);
    setSharedShadowMaterial(surface.material, shared.material);

    expect(runCasterOf(surface.material, CAST)).toBe(shared.caster);
  });

  it('draws a surface with its own depth through its own caster', () => {
    const surface = surfaceWithCaster(true);
    setSharedShadowMaterial(surface.material, surfaceWithCaster(false).material);

    expect(runCasterOf(surface.material, CAST)).toBe(surface.caster);
  });

  it('draws a sharing surface with no shared material through its own caster', () => {
    const surface = surfaceWithCaster(false);

    expect(runCasterOf(surface.material, CAST)).toBe(surface.caster);
  });
});
