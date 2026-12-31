import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { floatWord } from '../../godot/math/floatBits';
import { SH_FLOATS } from '../../godot/rendering/lightmapCapture';
import type { CaptureProbes } from '../../resources/lightmapgidata/captureProbes';
import type { LightmapUser } from '../../resources/lightmapgidata/types';
import { captureGi, lightmapGi } from '../../shaders/spatial/lightmaps';
import { DebugDraw } from '../../godot/scene/viewport';
import { drawnMaterialOf, setDebugReplacements } from '../../shaders/pipeline/debugSurfaces';
import { drawInDebugMode } from '../debugDraw/debugDraw.testkit';
import { fireSceneRender } from '../testing/fireSceneRender';
import { drawnGiOf, drawsGi, holdCaptureSubject } from './drawnGi';
import type { CaptureSubject } from './lightmapCaptures';
import { bindLightmap } from './lightmapProgram';
import { assignedUsers, LightmapInstance, lightmapsOf } from './sceneLightmaps';

const SLICE = 2;

const FLOOR: LightmapUser = {
  path: '../Floor',
  uvScale: { x: 0.25, y: 0.5, width: 0.5, height: 0.125 },
  sliceIndex: SLICE,
  subInstance: -1,
};

/** One tetrahedron round the origin, every point lit by the same SH. */
const PROBES: CaptureProbes = {
  points: new Float32Array([-10, -10, -10, 30, -10, -10, -10, 30, -10, -10, -10, 30]),
  tetrahedra: [0, 1, 2, 3],
  bsp: new Int32Array([floatWord(1), 0, 0, floatWord(100), -2147483648, -1]),
  sh: new Float32Array(4 * SH_FLOATS),
};

/** A LightmapGI with an atlas, a 2 m box round the origin, probes, and the Floor as its user. */
function floorLightmap(): LightmapInstance {
  const lightmap = new LightmapInstance(new THREE.Object3D());
  lightmap.atlas = new THREE.DataArrayTexture();
  lightmap.shadowmask = new THREE.DataArrayTexture();
  lightmap.bounds = { position: { x: -1, y: -1, z: -1 }, size: { x: 2, y: 2, z: 2 } };
  lightmap.captureProbes = PROBES;
  lightmap.users = assignedUsers('Root/Lightmap', [FLOOR], undefined);
  return lightmap;
}

function sceneWith(lightmap: LightmapInstance): THREE.Scene {
  const scene = new THREE.Scene();
  scene.add(lightmap.object);
  lightmapsOf(scene).add(lightmap);
  return scene;
}

/** Renders `scene` from +Z, looking at the origin or away from it. */
function render(scene: THREE.Scene, lookAt: THREE.Vector3): void {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(lookAt);
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  fireSceneRender(scene, camera);
}

/** The draw of `material` on a mesh of its own in `scene`. */
const drawOf = (scene: THREE.Scene, material: THREE.Material, object: THREE.Object3D = new THREE.Mesh()) => ({
  scene,
  object,
  material,
});

const TOWARDS_LIGHTMAP = new THREE.Vector3(0, 0, 0);
const AWAY_FROM_LIGHTMAP = new THREE.Vector3(0, 0, 20);

function ballAtOrigin(): CaptureSubject {
  return {
    links: { path: 'Root/Ball' },
    isIndexed: true,
    worldBox: (target) => target.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)),
  };
}

/** A material that reads the lightmap of the Floor in `scene`. */
function floorMaterial(scene: THREE.Scene): THREE.Material {
  const material = new THREE.MeshStandardMaterial();
  bindLightmap(material, lightmapsOf(scene).assignmentFor('Root/Floor'));
  return material;
}

describe('drawnGiOf', () => {
  it('reads no lightmap for a transparent material, which only the opaque list lights', () => {
    const scene = sceneWith(floorLightmap());
    const material = floorMaterial(scene);
    material.transparent = true;
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, material))).toBeNull();
  });

  it('reads the lightmap of a material bound to a drawn one, at its slot and slice', () => {
    const lightmap = floorLightmap();
    const scene = sceneWith(lightmap);
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, floorMaterial(scene)))).toEqual({
      gi: lightmapGi({
        index: 0,
        slice: SLICE,
        uvScale: FLOOR.uvScale,
        usesSphericalHarmonics: false,
      }),
      textures: { lightmap: lightmap.atlas, shadowmask: lightmap.shadowmask },
    });
  });

  it("reads the surface's lightmap for its replacement in the Lighting debug mode", () => {
    const scene = sceneWith(floorLightmap());
    const material = floorMaterial(scene);
    const replacement = new THREE.MeshStandardMaterial();
    setDebugReplacements(material, () => ({ material: replacement, dispose: () => {} }));
    render(scene, TOWARDS_LIGHTMAP);
    const own = drawnGiOf(drawOf(scene, material));

    const drawn = drawInDebugMode(DebugDraw.LIGHTING, () =>
      drawnGiOf(drawOf(scene, drawnMaterialOf(material)))
    );
    expect(drawn).toEqual(own);
  });

  it('reads no lightmap in the Unshaded debug mode (renderer_scene_render_rd.cpp:1455)', () => {
    const scene = sceneWith(floorLightmap());
    render(scene, TOWARDS_LIGHTMAP);

    const drawn = drawInDebugMode(DebugDraw.UNSHADED, () => drawnGiOf(drawOf(scene, floorMaterial(scene))));
    expect(drawn).toBeNull();
  });

  it('keeps the capture in the Unshaded debug mode (render_forward_clustered.cpp:1005)', () => {
    const scene = sceneWith(floorLightmap());
    const ball = ballAtOrigin();
    lightmapsOf(scene).captures.add(ball, () => {});
    const host = new THREE.Mesh();
    holdCaptureSubject(host, ball);
    render(scene, TOWARDS_LIGHTMAP);

    const draw = drawOf(scene, new THREE.MeshStandardMaterial(), host);
    expect(drawInDebugMode(DebugDraw.UNSHADED, () => drawnGiOf(draw))).toEqual({ gi: captureGi(0) });
  });

  it('reads no lightmap for a material bound to one the cull leaves out', () => {
    const scene = sceneWith(floorLightmap());
    render(scene, AWAY_FROM_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, floorMaterial(scene)))).toBeNull();
  });

  it('reads the capture of a host whose instance holds one', () => {
    const scene = sceneWith(floorLightmap());
    const ball = ballAtOrigin();
    lightmapsOf(scene).captures.add(ball, () => {});
    const host = new THREE.Mesh();
    holdCaptureSubject(host, ball);
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, new THREE.MeshStandardMaterial(), host))).toEqual({ gi: captureGi(0) });
  });

  it("reads its host's capture for a point draw the host holds", () => {
    const scene = sceneWith(floorLightmap());
    const ball = ballAtOrigin();
    lightmapsOf(scene).captures.add(ball, () => {});
    const host = new THREE.Mesh();
    const points = new THREE.Points();
    host.add(points);
    holdCaptureSubject(host, ball);
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, new THREE.MeshStandardMaterial(), points))).toEqual({ gi: captureGi(0) });
  });

  it('reads no capture for an instance the cull gives none (edge case)', () => {
    const scene = sceneWith(floorLightmap());
    const ball = { ...ballAtOrigin(), isIndexed: false };
    lightmapsOf(scene).captures.add(ball, () => {});
    const host = new THREE.Mesh();
    holdCaptureSubject(host, ball);
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, new THREE.MeshStandardMaterial(), host))).toBeNull();
  });

  it('reads no capture once the host unbinds its subject (edge case)', () => {
    const scene = sceneWith(floorLightmap());
    const ball = ballAtOrigin();
    lightmapsOf(scene).captures.add(ball, () => {});
    const host = new THREE.Mesh();
    holdCaptureSubject(host, ball)();
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, new THREE.MeshStandardMaterial(), host))).toBeNull();
  });

  it('keeps the capture while another material of the host still holds it (edge case)', () => {
    const scene = sceneWith(floorLightmap());
    const ball = ballAtOrigin();
    lightmapsOf(scene).captures.add(ball, () => {});
    const host = new THREE.Mesh();
    holdCaptureSubject(host, ball);
    const releaseFaded = holdCaptureSubject(host, ball);
    releaseFaded();
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, new THREE.MeshStandardMaterial(), host))).toEqual({ gi: captureGi(0) });
  });

  it('reads nothing for a material with neither lightmap nor capture', () => {
    const scene = sceneWith(floorLightmap());
    render(scene, TOWARDS_LIGHTMAP);

    expect(drawnGiOf(drawOf(scene, new THREE.MeshStandardMaterial()))).toBeNull();
  });
});

describe('drawsGi', () => {
  it('answers whether drawnGiOf gives a lightmap, a capture or nothing', () => {
    const scene = sceneWith(floorLightmap());
    const ball = ballAtOrigin();
    lightmapsOf(scene).captures.add(ball, () => {});
    const host = new THREE.Mesh();
    holdCaptureSubject(host, ball);
    const glass = floorMaterial(scene);
    glass.transparent = true;
    render(scene, TOWARDS_LIGHTMAP);

    expect([
      drawsGi(scene, new THREE.Mesh(), floorMaterial(scene)),
      drawsGi(scene, host, new THREE.MeshStandardMaterial()),
      drawsGi(scene, new THREE.Mesh(), glass),
      drawsGi(scene, new THREE.Mesh(), new THREE.MeshStandardMaterial()),
    ]).toEqual([true, true, false, false]);
  });
});
