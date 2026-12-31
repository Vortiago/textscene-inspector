import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import { createSceneDepthPrepass } from './depthPrepass';
import type { BackBufferHint } from '../../shaders/language/shaderTree';
import { drawWithDebugSurfaces, setDebugReplacements } from '../../shaders/pipeline/debugSurfaces';
import { setPrepassDraw } from '../../shaders/pipeline/depthPrepass';
import { setBuffersRead } from '../../shaders/spatial/buffersRead';
import { PLAIN_SAMPLERS } from '../../shaders/spatial/storedSampler';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState';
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
    domElement: { width: 800 },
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

/** A surface whose maker set the prepass to draw `depthMaterial`, or to skip the surface when null. */
function surface(depthMaterial: THREE.Material | null = new THREE.MeshBasicMaterial()): THREE.Material {
  const material = new THREE.MeshBasicMaterial({ transparent: true });
  setPrepassDraw(material, depthMaterial && { material: depthMaterial });
  return material;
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
  it("draws the material its maker set for a surface's depth", () => {
    const depthMaterial = new THREE.MeshBasicMaterial();
    const mesh = meshOf(surface(depthMaterial));
    const [draw] = prepassDraws(mesh);
    expect(draw!.object).toBe(mesh);
    expect(draw!.material).toBe(depthMaterial);
  });

  it('draws an opaque surface no maker set a draw for with its own program', () => {
    const material = new THREE.MeshBasicMaterial();
    expect(prepassDraws(meshOf(material))[0]!.material).toBe(material);
  });

  it('draws only the groups of a mesh whose surfaces draw a prepass', () => {
    const mesh = meshOf([surface(null), surface()]);
    mesh.geometry.clearGroups();
    mesh.geometry.addGroup(0, 6, 0);
    mesh.geometry.addGroup(6, 6, 1);
    expect(prepassDraws(mesh).map((draw) => draw.group?.materialIndex)).toEqual([1]);
  });

  it('draws nothing for a surface whose maker set no prepass draw', () => {
    expect(prepassDraws(meshOf(surface(null)))).toEqual([]);
  });

  it('draws nothing for a hidden mesh or a hidden surface', () => {
    const hidden = meshOf(surface());
    hidden.visible = false;
    const hiddenSurface = surface();
    hiddenSurface.visible = false;
    expect(prepassDraws(hidden, meshOf(hiddenSurface))).toEqual([]);
  });

  it('draws nothing for a mesh outside the camera layers or its frustum', () => {
    const otherLayer = meshOf(surface());
    otherLayer.layers.set(5);
    const behind = meshOf(surface());
    behind.position.set(0, 0, 20);
    behind.updateMatrixWorld(true);
    expect(prepassDraws(otherLayer, behind)).toEqual([]);
  });

  it("draws in the state the mesh's own draw hooks give, and restores it after (edge case)", () => {
    const mesh = meshOf(surface());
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

describe('the depth of a replaced surface', () => {
  /** The depth the prepass draws of a surface in the Lighting mode, beside a surface that reads `hints`. */
  function depthBeside(hints: ReadonlySet<BackBufferHint>): 'own' | 'replaced' {
    const [own, replaced] = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    const reader = surface(null);
    const replacement = surface(replaced);
    setBuffersRead(reader, { hints, samplers: PLAIN_SAMPLERS });
    onTestFinished(() => reader.dispose());
    const replacedSurface = surface(own);
    setDebugReplacements(replacedSurface, () => ({ material: replacement, dispose: () => {} }));
    const meshes = [meshOf(replacedSurface), meshOf(reader)];
    const [draw] = drawWithDebugSurfaces('lighting', () => prepassDraws(...meshes), undefined);
    return draw!.material === replaced ? 'replaced' : 'own';
  }

  it('is of its replacement where a surface reads the normals (render_forward_clustered.cpp:1903)', () => {
    expect(depthBeside(new Set(['hint_normal_roughness_texture']))).toBe('replaced');
  });

  it('is of its replacement where a screen-space effect reads them', () => {
    screenSpaceState[SCREEN_SPACE_STATE.writesNormals] = 1;
    onTestFinished(() => void (screenSpaceState[SCREEN_SPACE_STATE.writesNormals] = 0));
    expect(depthBeside(new Set())).toBe('replaced');
  });

  it('is its own where none does', () => {
    expect(depthBeside(new Set(['hint_screen_texture']))).toBe('own');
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
    scene.add(meshOf(surface()), meshOf(surface()), sentinel);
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
