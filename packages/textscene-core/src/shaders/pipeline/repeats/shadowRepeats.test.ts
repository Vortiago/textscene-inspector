import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { setPassCast, setShadowCaster, shadowCasterOf, type ShadowCast } from '../shadowCasters';
import { repeatedDrawOf } from './repeatedDraw';
import { setRepeatInstance, setRepeatMaterial } from './repeatSources';
import { casterLookupNow, drawsInShadowRun, startShadowViews, takeMembersPastFirst } from './shadowRepeats';

const GEOMETRY = new THREE.BoxGeometry();
const CAST: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: false };
const DEPTH = new THREE.MeshDepthMaterial();

/** What the walk reads of a renderer: its canvas, target, cube face and viewport. */
function fakeRenderer(): THREE.WebGLRenderer {
  const gl = { VIEWPORT: 0x0ba2, getParameter: () => new Int32Array([0, 0, 512, 512]) };
  return {
    domElement: { width: 800 },
    getContext: () => gl,
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    state: { viewport: () => {} },
  } as unknown as THREE.WebGLRenderer;
}

function castingMaterial(): THREE.Material {
  const material = new THREE.MeshBasicMaterial();
  setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
  setShadowCaster(material, { casterOf: () => new THREE.MeshBasicMaterial(), drawsOwnDepth: false });
  return material;
}

/** A caster whose hook notes the geometry each draw of it reads. */
function casterAt(x: number, material: THREE.Material, drawn: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(GEOMETRY, material);
  mesh.castShadow = true;
  mesh.onBeforeRender = () => {};
  setRepeatInstance(mesh.onBeforeRender, { isDrawn: () => true, lodIndex: () => 0 });
  mesh.onBeforeShadow = (_r, _o, _c, _s, geometry) => drawn.push(geometry);
  mesh.position.set(x, 0, -5);
  return mesh;
}

function shadowCamera(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  camera.updateMatrixWorld();
  return camera;
}

afterEach(() => setPassCast(null));

describe('drawsInShadowRun', () => {
  it("draws a view's equal casters once, through the first, at the view's first hook", () => {
    setPassCast(CAST);
    startShadowViews();
    const drawn: THREE.BufferGeometry[] = [];
    const material = castingMaterial();
    const scene = new THREE.Scene();
    const casters = [0, 0.1, 0.2].map((x) => casterAt(x, material, drawn));
    scene.add(...casters);
    scene.updateMatrixWorld();
    const renderer = fakeRenderer();
    const camera = shadowCamera();

    const inRun = casters.map((caster) =>
      drawsInShadowRun(renderer, caster, camera, camera, DEPTH, material, null)
    );

    expect(inRun).toEqual([true, true, true]);
    expect(drawn).toHaveLength(1);
    expect(repeatedDrawOf(drawn[0]!)?.members).toEqual(casters);
    expect(takeMembersPastFirst()).toBe(2);
  });

  it('leaves a caster with no partner to its own draw', () => {
    setPassCast(CAST);
    startShadowViews();
    const material = castingMaterial();
    const scene = new THREE.Scene();
    const caster = casterAt(0, material, []);
    scene.add(caster, casterAt(0.1, castingMaterial(), []));
    scene.updateMatrixWorld();
    const camera = shadowCamera();

    expect(drawsInShadowRun(fakeRenderer(), caster, camera, camera, DEPTH, material, null)).toBe(false);
  });

  it("leaves a run to three's own draws until three's pass reaches its geometry", () => {
    setPassCast(CAST);
    startShadowViews();
    const drawn: THREE.BufferGeometry[] = [];
    const material = castingMaterial();
    const scene = new THREE.Scene();
    const first = casterAt(0, material, []);
    const unseen = new THREE.BoxGeometry();
    const casters = [0.1, 0.2].map((x) => casterAt(x, material, drawn));
    for (const caster of casters) caster.geometry = unseen;
    scene.add(first, ...casters);
    scene.updateMatrixWorld();
    const camera = shadowCamera();

    drawsInShadowRun(fakeRenderer(), first, camera, camera, DEPTH, material, null);

    expect(drawn).toHaveLength(0);
  });

  it('walks again for a new view', () => {
    setPassCast(CAST);
    startShadowViews();
    const drawn: THREE.BufferGeometry[] = [];
    const material = castingMaterial();
    const scene = new THREE.Scene();
    const casters = [0, 0.1].map((x) => casterAt(x, material, drawn));
    scene.add(...casters);
    scene.updateMatrixWorld();
    const renderer = fakeRenderer();
    const camera = shadowCamera();
    drawsInShadowRun(renderer, casters[0]!, camera, camera, DEPTH, material, null);

    camera.position.x = 1;
    camera.updateMatrixWorld();
    drawsInShadowRun(renderer, casters[0]!, camera, camera, DEPTH, material, null);

    expect(drawn).toHaveLength(2);
  });

  it('gives each view of a pass its own run, which the next pass draws again', () => {
    setPassCast(CAST);
    const drawn: THREE.BufferGeometry[] = [];
    const material = castingMaterial();
    const scene = new THREE.Scene();
    const casters = [0, 0.1].map((x) => casterAt(x, material, drawn));
    scene.add(...casters);
    scene.updateMatrixWorld();
    const renderer = fakeRenderer();
    const near = shadowCamera();
    const far = shadowCamera();
    far.position.x = 1;
    far.updateMatrixWorld();
    const drawPass = () => {
      startShadowViews();
      for (const view of [near, far])
        drawsInShadowRun(renderer, casters[0]!, view, view, DEPTH, material, null);
    };

    drawPass();
    drawPass();

    expect(drawn[0]).not.toBe(drawn[1]);
    expect(drawn.slice(2)).toEqual(drawn.slice(0, 2));
  });
});

describe('startShadowViews', () => {
  it("culls each view with the frustum three's pass reads from the light's shadow", () => {
    setPassCast(CAST);
    const light = new THREE.DirectionalLight();
    light.castShadow = true;
    // A frustum behind every caster: three's pass draws none of them in this view.
    const behind = new THREE.Frustum(new THREE.Plane(new THREE.Vector3(0, 0, 1), -100));
    light.shadow.getFrustum = () => behind;
    startShadowViews([light]);
    const drawn: THREE.BufferGeometry[] = [];
    const material = castingMaterial();
    const scene = new THREE.Scene();
    const casters = [0, 0.1].map((x) => casterAt(x, material, drawn));
    scene.add(...casters);
    scene.updateMatrixWorld();
    const camera = shadowCamera();

    light.shadow.getFrustum();
    const inRun = drawsInShadowRun(fakeRenderer(), casters[0]!, camera, camera, DEPTH, material, null);

    expect([inRun, drawn]).toEqual([false, []]);
  });
});

describe("a watched shadow's cull", () => {
  /** A light whose shadow frustum holds every caster, as three asks for it at the start of a view. */
  function lightOver(camera: THREE.Camera): { light: THREE.DirectionalLight; frustum: THREE.Frustum } {
    const light = new THREE.DirectionalLight();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    light.shadow.getFrustum = () => frustum;
    return { light, frustum };
  }

  function walkedScene(material: THREE.Material, alone: THREE.Mesh) {
    setPassCast(CAST);
    const casters = [0, 0.1].map((x) => casterAt(x, material, []));
    const scene = new THREE.Scene();
    scene.add(...casters, alone);
    scene.updateMatrixWorld();
    const camera = shadowCamera();
    const { light, frustum } = lightOver(camera);
    startShadowViews([light]);
    const viewFrustum = light.shadow.getFrustum();
    drawsInShadowRun(fakeRenderer(), casters[0]!, camera, camera, DEPTH, material, null);
    return { casters, light, frustum: viewFrustum, expected: frustum };
  }

  it("leaves out of three's walk each caster a run drew", () => {
    const material = castingMaterial();
    const { casters, frustum } = walkedScene(material, casterAt(5, castingMaterial(), []));

    expect(casters.map((caster) => frustum.intersectsObject(caster))).toEqual([false, false]);
  });

  it("keeps in three's walk a caster in view that no run drew", () => {
    const alone = casterAt(5, castingMaterial(), []);
    const { frustum } = walkedScene(castingMaterial(), alone);

    expect(frustum.intersectsObject(alone)).toBe(true);
  });

  it("culls each caster anew once three asks for the next view's frustum", () => {
    const material = castingMaterial();
    const { casters, light } = walkedScene(material, casterAt(5, castingMaterial(), []));

    const next = light.shadow.getFrustum();

    expect(next.intersectsObject(casters[1]!)).toBe(true);
  });
});

describe('casterLookupNow', () => {
  it("looks up three's shared depth outside a walk's run", () => {
    expect(casterLookupNow()).toBe(shadowCasterOf);
  });
});
