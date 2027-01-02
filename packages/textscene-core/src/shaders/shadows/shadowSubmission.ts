import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import type { Drawable } from '../pipeline/drawable.js';
import { drawRange, restoreDrawnRange, skipDraw } from '../pipeline/drawnRange.js';
import { drawShadowCaster, oppositeSide, passCastNow, surfaceCasterOf } from '../pipeline/shadowCasters.js';
import { UniformRanges } from '../uniforms/uniformBlock.js';
import { ShadowRecords } from './shadowRecords.js';
import { shadowPassHooks } from './shadowPassHooks.js';
import { CUBE_FACE_CAST } from './positional/atlasDepthKinds.js';
import { listsCaster, type ShadowList } from './shadowList.js';
import { ShadowViews } from './shadowViews.js';

/** Three registers and uploads a visible mesh before checking material.visible (WebGLShadowMap.js:532). */
const UPLOAD = new THREE.MeshBasicMaterial({ visible: false });

/** Three traverses receivers only on a change of map type (WebGLShadowMap.js:130-152). */
class CasterScene extends THREE.Scene {
  source: THREE.Scene | null = null;

  override traverse(visit: (object: THREE.Object3D) => void): void {
    if (this.source) this.source.traverse(visit);
    else super.traverse(visit);
  }
}

/** A flat pass with one upload of each source, then the selected view, then three's own casters. */
export class ShadowSubmission {
  private readonly scene = new CasterScene();
  private readonly uploads = new THREE.Group();
  private pass = 0;
  private readonly seen = perObject((_geometry: THREE.BufferGeometry) => ({ pass: 0 }));
  private readonly draw = new THREE.Mesh();
  readonly casters: THREE.Object3D[] = [this.draw];
  private readonly owned: Drawable[] = [];
  private readonly views = new ShadowViews();
  private records?: ShadowRecords;
  private readonly uploadOf = perObject((geometry: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(geometry, UPLOAD);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.layers.enableAll();
    return { mesh, pass: 0 };
  });

  constructor() {
    this.draw.castShadow = true;
    this.draw.frustumCulled = false;
    this.draw.layers.enableAll();
    this.draw.onBeforeShadow = this.drawList;
    this.draw.onAfterShadow = restoreDrawnRange;
    this.scene.add(this.uploads, this.draw);
  }

  /** @perFrame */
  count(renderer: THREE.WebGLRenderer): void {
    if (this.records) shadowPassHooks().countRecords?.(renderer, this.records.extra, this.records.bytes);
  }

  /** @perFrame */
  prepare(
    renderer: THREE.WebGLRenderer,
    lights: readonly THREE.Light[],
    scene: THREE.Scene,
    camera: THREE.Camera,
    casters: readonly Drawable[]
  ): THREE.Scene {
    if (renderer.shadowMap.type === THREE.VSMShadowMap) return scene;
    this.pass++;
    let shared = false;
    let nativeRoot: THREE.Object3D | null = null;
    for (let i = 0; i < casters.length; i++) {
      const object = casters[i]!;
      // Both sources collect in tree order. Three visits a native caster's descendants itself.
      if (nativeRoot) {
        if (descendsFrom(object, nativeRoot)) {
          this.casters.push(object);
          continue;
        }
        nativeRoot = null;
      }
      if (listsCaster(object)) {
        this.owned.push(object);
        if (!shared) {
          const state = this.seen(object.geometry);
          shared = state.pass === this.pass;
          state.pass = this.pass;
        }
      } else {
        if (object.children.length) nativeRoot = object;
        this.scene.children.push(object);
        this.casters.push(object);
      }
    }
    if (!shared) return scene;
    const reversed = renderer.state.buffers.depth.getReversed();
    if (!this.records) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      this.records = new ShadowRecords(UniformRanges.forContext(gl));
    }
    const records = this.records;
    if (!this.views.prepare(lights, scene, camera, this.owned, renderer.domElement.width, reversed, records))
      return scene;
    records.begin(renderer);
    this.scene.source = scene;
    this.uploads.visible = true;
    const { active } = this.views;
    for (let i = 0; i < active.length; i++) {
      const { draws } = active[i]!;
      for (let j = 0; j < draws.length; j++) {
        const source = this.uploadOf(draws[j]!.object.geometry);
        if (source.pass === this.pass) continue;
        source.pass = this.pass;
        this.uploads.children.push(source.mesh);
      }
    }
    return this.scene;
  }

  /** @perFrame */
  clear(): void {
    this.scene.source = null;
    this.records?.clear();
    this.views.clear();
    truncate(this.owned, 0);
    truncate(this.casters, 1);
    truncate(this.scene.children, 2);
    truncate(this.uploads.children, 0);
  }

  /** Three binds each target, viewport and bias immediately before this hook.
   * @perFrame
   */
  private readonly drawList: THREE.Object3D['onBeforeShadow'] = (
    renderer,
    _object,
    _camera,
    shadowCamera,
    geometry,
    depth
  ) => {
    this.uploads.visible = false;
    const list = this.views.list(shadowCamera, renderer.getActiveCubeFace());
    if (list) drawList(renderer, shadowCamera, depth, list, this.records!);
    skipDraw(geometry);
  };
}

/** @perFrame */
function descendsFrom(object: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let parent = object.parent; parent; parent = parent.parent) {
    if (parent === root) return true;
  }
  return false;
}

/** @perFrame */
function drawList(
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
  depth: THREE.Material,
  list: ShadowList,
  records: ShadowRecords
): void {
  const cast = passCastNow() ?? CUBE_FACE_CAST;
  const { draws } = list;
  const shared = shadowPassHooks().repeatedDepth?.(depth);
  if (shared && (depth as THREE.MeshDistanceMaterial).isMeshDistanceMaterial) {
    const state = renderer.properties.get(shared) as { light?: THREE.Light };
    state.light = (renderer.properties.get(depth) as { light: THREE.Light }).light;
  }
  for (let i = 0; i < draws.length; i++) {
    const draw = draws[i]!;
    const { object, material, geometry, group, lod } = draw;
    const side = cast.paraboloidSide === -1 ? oppositeSide(draw.side) : draw.side;
    const caster = draw.own ? surfaceCasterOf(material, cast)! : draw.offset >= 0 ? shared! : depth;
    caster.side = side;
    if (draw.offset < 0 || draw.own)
      object.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
    if (lod) drawRange(geometry, group, lod);
    try {
      records.select(draw, caster);
      if (draw.own) drawShadowCaster(renderer, camera, geometry, caster, object, group!);
      else renderer.renderBufferDirect(camera, null!, geometry, caster, object, group!);
    } finally {
      records.endDraw(draw);
      if (lod) restoreDrawnRange();
    }
  }
}
