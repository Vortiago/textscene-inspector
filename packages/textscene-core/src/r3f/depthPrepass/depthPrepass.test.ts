import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createSceneDepthPrepass } from './depthPrepass';
import {
  DRAWN_OPAQUE_PREPASS,
  FADED_OPAQUE_PREPASS,
  opaquePrepassUserData,
  type OpaquePrepass,
} from '../materials/opaquePrepass';
import { DEPTH_PREPASS_OPAQUE_THRESHOLD } from '../../godot/rendering/opaquePrepass';
import { cameraLookingAt } from '../testing/threePasses';
import { profiledRendererMembers, profiledWindow, stepCpuMs } from '../frameProfile/frameProfile.testkit';

interface PrepassDraw {
  object: THREE.Object3D;
  material: THREE.Material;
  group: THREE.GeometryGroup | null;
  elements: number;
}

/** A renderer that records each draw instead of drawing it. */
function recordingRenderer(draws: PrepassDraw[]): THREE.WebGLRenderer {
  return {
    renderBufferDirect(
      _camera: THREE.Camera,
      _scene: THREE.Scene,
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      object: THREE.Object3D,
      group: THREE.GeometryGroup | null
    ) {
      draws.push({ object, material, group, elements: geometry.drawRange.count });
    },
  } as unknown as THREE.WebGLRenderer;
}

function surface(prepass: OpaquePrepass): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ transparent: true, userData: opaquePrepassUserData(prepass) });
}

/** A mesh at the origin, in front of {@link CAMERA}. */
function meshOf(material: THREE.Material | THREE.Material[]): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  mesh.updateMatrixWorld(true);
  return mesh;
}

const CAMERA = cameraLookingAt({ x: 0, y: 0, z: 5 });
CAMERA.updateProjectionMatrix();

/** The prepass draws a sentinel makes when three draws it in a scene of `objects`. */
function prepassDraws(...objects: THREE.Object3D[]): PrepassDraw[] {
  const { first: sentinel, last } = createSceneDepthPrepass();
  const scene = new THREE.Scene();
  scene.add(...objects, sentinel, last);
  scene.updateMatrixWorld(true);
  const draws: PrepassDraw[] = [];
  const args = [recordingRenderer(draws), scene, CAMERA] as unknown as Parameters<
    THREE.Object3D['onBeforeRender']
  >;
  sentinel.mesh.onBeforeRender(...args);
  return draws;
}

describe('the previewer’s depth prepass', () => {
  it("draws a prepass surface's depth alone, cut at the depth prepass threshold", () => {
    const mesh = meshOf(surface(DRAWN_OPAQUE_PREPASS));
    const [draw] = prepassDraws(mesh);
    expect(draw!.object).toBe(mesh);
    expect(draw!.material).toMatchObject({
      colorWrite: false,
      depthWrite: true,
      alphaTest: DEPTH_PREPASS_OPAQUE_THRESHOLD,
    });
  });

  it("keeps a scissor above the prepass threshold, as Godot's depth draw cuts at both", () => {
    const material = surface(DRAWN_OPAQUE_PREPASS);
    material.alphaTest = 0.995;
    expect(prepassDraws(meshOf(material))[0]!.material.alphaTest).toBe(0.995);
  });

  it('draws the cut depth copy of an opaque prepass surface too, not its uncut program', () => {
    const material = new THREE.MeshBasicMaterial({ userData: opaquePrepassUserData(DRAWN_OPAQUE_PREPASS) });
    expect(prepassDraws(meshOf(material))[0]!.material.alphaTest).toBe(DEPTH_PREPASS_OPAQUE_THRESHOLD);
  });

  it('draws an opaque surface with its own program', () => {
    const material = new THREE.MeshBasicMaterial();
    expect(prepassDraws(meshOf(material))[0]!.material).toBe(material);
  });

  it('draws only the groups of a mesh whose surfaces draw a prepass', () => {
    const mesh = meshOf([surface(FADED_OPAQUE_PREPASS), surface(DRAWN_OPAQUE_PREPASS)]);
    mesh.geometry.clearGroups();
    mesh.geometry.addGroup(0, 6, 0);
    mesh.geometry.addGroup(6, 6, 1);
    expect(prepassDraws(mesh).map((draw) => draw.group?.materialIndex)).toEqual([1]);
  });

  it('draws nothing for a surface its fade forces into the alpha pass', () => {
    expect(prepassDraws(meshOf(surface(FADED_OPAQUE_PREPASS)))).toEqual([]);
  });

  it('draws nothing for a hidden mesh or a hidden surface', () => {
    const hidden = meshOf(surface(DRAWN_OPAQUE_PREPASS));
    hidden.visible = false;
    const hiddenSurface = surface(DRAWN_OPAQUE_PREPASS);
    hiddenSurface.visible = false;
    expect(prepassDraws(hidden, meshOf(hiddenSurface))).toEqual([]);
  });

  it('draws nothing for a mesh outside the camera layers or its frustum', () => {
    const otherLayer = meshOf(surface(DRAWN_OPAQUE_PREPASS));
    otherLayer.layers.set(5);
    const behind = meshOf(surface(DRAWN_OPAQUE_PREPASS));
    behind.position.set(0, 0, 20);
    behind.updateMatrixWorld(true);
    expect(prepassDraws(otherLayer, behind)).toEqual([]);
  });

  it("draws in the state the mesh's own draw hooks give, and restores it after (edge case)", () => {
    const mesh = meshOf(surface(DRAWN_OPAQUE_PREPASS));
    const count = mesh.geometry.drawRange.count;
    mesh.onBeforeRender = (_r, _s, _c, geometry) => (geometry.drawRange.count = 0);
    mesh.onAfterRender = (_r, _s, _c, geometry) => (geometry.drawRange.count = count);

    const [draw] = prepassDraws(mesh);

    expect(draw!.elements).toBe(0);
    expect(mesh.geometry.drawRange.count).toBe(count);
  });
});

describe('createSceneDepthPrepass', () => {
  it('tests the opaque colour pass EQUAL, as Forward+ does', () => {
    const material = new THREE.MeshBasicMaterial();
    const { first, last } = createSceneDepthPrepass();
    const scene = new THREE.Scene().add(meshOf(material), first, last);
    const args = [recordingRenderer([]), scene, CAMERA] as unknown as Parameters<
      THREE.Object3D['onBeforeRender']
    >;
    first.mesh.onBeforeRender(...args);
    expect(material.depthFunc).toBe(THREE.EqualDepth);
  });
});

describe('the depth prepass under a frame profile', () => {
  it.each([false, true])('times only its draws when a surface throws: %s', (throws) => {
    let time = 0;
    const renderer = {
      renderBufferDirect: () => {
        time += 1;
        if (throws) throw new Error('surface draw failed');
      },
      ...profiledRendererMembers(),
    } as unknown as THREE.WebGLRenderer;
    const { first: sentinel } = createSceneDepthPrepass();
    const scene = new THREE.Scene();
    scene.add(meshOf(surface(DRAWN_OPAQUE_PREPASS)), meshOf(surface(DRAWN_OPAQUE_PREPASS)), sentinel);
    scene.updateMatrixWorld(true);
    const args = [renderer, scene, CAMERA] as unknown as Parameters<THREE.Object3D['onBeforeRender']>;

    const stats = profiledWindow(
      renderer,
      () => time,
      () => {
        const draw = () => sentinel.mesh.onBeforeRender(...args);
        if (throws) expect(draw).toThrow('surface draw failed');
        else draw();
        time += 1;
      }
    );

    expect(stepCpuMs(stats)).toEqual([
      ['Depth prepass', throws ? 1 : 2],
      ['Other', 1],
    ]);
  });
});
