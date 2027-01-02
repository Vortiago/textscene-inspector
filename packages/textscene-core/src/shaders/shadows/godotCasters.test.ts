import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { castsShadowUserData } from '../pipeline/castsShadow';
import { installDrawnRange } from '../pipeline/drawnRange';
import { castGodotShadows, listedCasterOf, setListedCaster } from './godotCasters';

/** A renderer whose own draw records each call, as three's shadow map makes it after the hook. */
function recordingRenderer() {
  const ownDraw = vi.fn();
  const renderer = { render: () => {}, renderBufferDirect: ownDraw } as unknown as THREE.WebGLRenderer;
  installDrawnRange(renderer);
  return { renderer, ownDraw };
}

/** three passes no group for a mesh of one material. */
const NO_GROUP = null as unknown as THREE.GeometryGroup;

/** One shadow draw of `mesh` as three's shadow map makes it: the hook, its draw, then the after hook. */
function castShadowOf(renderer: THREE.WebGLRenderer, mesh: THREE.Mesh): void {
  const camera = new THREE.PerspectiveCamera();
  const depth = new THREE.MeshDepthMaterial();
  const scene = mesh as unknown as THREE.Scene;
  const group = null as unknown as THREE.Group;
  mesh.onBeforeShadow(renderer, scene, camera, camera, mesh.geometry, depth, group);
  renderer.renderBufferDirect(camera, scene, mesh.geometry, depth, mesh, NO_GROUP);
  mesh.onAfterShadow(renderer, scene, camera, camera, mesh.geometry, depth, group);
}

describe('castGodotShadows', () => {
  it("makes no draw of three's own for a surface that casts no shadow, so no program or binding is set", () => {
    const { renderer, ownDraw } = recordingRenderer();
    const material = new THREE.MeshBasicMaterial({ userData: castsShadowUserData(false) });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    castGodotShadows(mesh);

    castShadowOf(renderer, mesh);

    expect(ownDraw).not.toHaveBeenCalled();
  });

  it("makes three's own draw for a surface that casts with three's depth material", () => {
    const { renderer, ownDraw } = recordingRenderer();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    castGodotShadows(mesh);

    castShadowOf(renderer, mesh);

    expect(ownDraw).toHaveBeenCalledOnce();
  });

  it('gives a skipped surface its draw range back for its colour draw', () => {
    const { renderer } = recordingRenderer();
    const material = new THREE.MeshBasicMaterial({ userData: castsShadowUserData(false) });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    castGodotShadows(mesh);

    castShadowOf(renderer, mesh);

    expect(mesh.geometry.drawRange.count).toBe(Infinity);
  });
});

describe('listed caster hooks', () => {
  function boundMesh() {
    const mesh = new THREE.Mesh();
    castGodotShadows(mesh);
    const rule = listedCasterOf(mesh)!;
    mesh.onBeforeShadow = mesh.onBeforeShadow.bind(mesh);
    expect(listedCasterOf(mesh)).toBeUndefined();
    setListedCaster(mesh.onBeforeShadow, rule);
    return mesh;
  }

  it('keeps the standalone caster on its translated depth shader', () => {
    const mesh = boundMesh();
    const rule = listedCasterOf(mesh)!;
    expect(rule.usesOwnDepth).toBe(true);
    expect(rule.draws(mesh, new THREE.Camera())).toBe(true);
  });

  it('stops listing an object when the host replaces the draw hook', () => {
    const mesh = boundMesh();
    mesh.onBeforeShadow = THREE.Object3D.prototype.onBeforeShadow;
    expect(listedCasterOf(mesh)).toBeUndefined();
  });

  it('leaves custom after hooks to three and recognises the restored pair', () => {
    const mesh = boundMesh();
    const after = mesh.onAfterShadow;
    mesh.onAfterShadow = after.bind(mesh);
    expect(listedCasterOf(mesh)).toBeUndefined();
    mesh.onAfterShadow = after;
    expect(listedCasterOf(mesh)?.usesOwnDepth).toBe(true);
  });
});
