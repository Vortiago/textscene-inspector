import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { compareSurfaceKeys } from '../../../godot/rendering/surfaceRepeats.js';
import { castsShadowOf } from '../castsShadow.js';
import { cameraFrustum } from '../cameraFrustum.js';
import { runCasterOf, shadowCasterOf, viewportOf } from '../shadowCasters.js';
import { transpiledCasterOf, type CasterLookup } from '../../shadows/transpiledCaster.js';
import { drawInSharedView } from '../../template/sharedDrawView.js';
import { repeatedDrawOf, RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats, type RepeatableDraw } from './repeatRuns.js';
import { repeatMaterialOf } from './repeatSources.js';
import { fillSurfaceFields, fillViewFields, RepeatView, SurfaceRepeat } from './surfaceRepeat.js';

/** A caster surface of the view's walk, kept from view to view by its place in the walk. */
interface CasterDraw extends RepeatableDraw {
  object: THREE.Object3D;
  material: THREE.Material;
  group: THREE.GeometryGroup | null;
  geometry: THREE.BufferGeometry;
  /** Filled once a pass, and its view fields once a view. */
  readonly ownRepeat: SurfaceRepeat;
}

/** The view the last walk drew. Written only by `startsNewView`; `startShadowViews` forgets it. */
const walkedView = {
  camera: null as THREE.Camera | null,
  target: null as THREE.WebGLRenderTarget | null,
  face: 0,
  viewport: new THREE.Vector4(),
  projection: new THREE.Matrix4(),
  inverse: new THREE.Matrix4(),
  stamp: 0,
};

/** Written only by `collectCandidates`, once a pass: the surfaces that may repeat, before a view culls. */
const candidatePool: CasterDraw[] = [];
const candidates: CasterDraw[] = [];
let candidatesRoot: THREE.Object3D | null = null;

/** Written only by `walkView`, which fills it for one view at a time. */
const casters: CasterDraw[] = [];
/** A pool per view of the pass, so a run's instances stay uploaded while its view's casters keep still. */
const repeatedByView: RepeatedDraws[] = [];
/** Written only by `walkView`; `startShadowViews` clears it. */
let viewsWalked = 0;
const view = new RepeatView('shadow');
const frustum = new THREE.Frustum();

/** Written only by a watched shadow's `getFrustum`: three culls the view under way with it (r187 `:358`). */
let viewFrustum: THREE.Frustum | null = null;

const watchedShadows = new WeakSet<THREE.LightShadow>();

/** True while a walk draws its runs through their first members' hooks. */
let isWalking = false;

/** Written only by `drawRun`: the members past each run's first, which three's draw count leaves out. */
let membersPastFirst = 0;

/** Written only by `noteUploaded`: the version of each geometry three last uploaded, until its dispose. */
// eslint-disable-next-line no-restricted-syntax -- an upload writes it and a dispose deletes it: perObject does neither.
const uploadedVersions = new WeakMap<THREE.BufferGeometry, number>();

/** An object's answer to three's cull of the view the walk drew (`stamp`), and its pass's surfaces. */
interface ObjectCull {
  stamp: number;
  isInView: boolean;
  /** Whether three's walk still draws a surface of the object in this view. */
  isThreeDrawn: boolean;
  /** Written once a pass: whether the object has a surface three draws however the walk runs. */
  hasOwnDraws: boolean;
  /** Written once a pass: whether three's pass has uploaded the geometry as it stands. */
  isUploaded: boolean;
}

/** Written only by `collectCandidate`, `castsInView` and `noteSingleDraws`: each candidate's cull. */
const objectCulls = perObject((_object: THREE.Object3D): ObjectCull => ({
  stamp: -1,
  isInView: false,
  isThreeDrawn: true,
  hasOwnDraws: false,
  isUploaded: false,
}));

/** The view whose culls three's walk reads; none from three's next `getFrustum` until that view's walk. */
let answeredView = -1;

const answeringFrustums = new WeakSet<THREE.Frustum>();

/** The surfaces of each object that the walk of view `stamp` drew in a run. */
const runSurfacesOf = perObject((_object: THREE.Object3D) => ({
  stamp: -1,
  groups: [] as (THREE.GeometryGroup | null)[],
}));

/**
 * A run draws a caster that reads each member, where three's shared depth material reads one.
 * @perFrame
 */
export function casterLookupNow(): CasterLookup {
  return isWalking ? runCasterOf : shadowCasterOf;
}

/**
 * Forgets the last view: a new pass of three's may draw the same view of a scene that has moved.
 * @perFrame
 */
export function startShadowViews(lights: readonly THREE.Light[] = []): void {
  for (let index = 0; index < lights.length; index++)
    watchFrustum((lights[index] as Partial<THREE.DirectionalLight>).shadow);
  viewFrustum = null;
  walkedView.camera = null;
  candidatesRoot = null;
  viewsWalked = 0;
}

/**
 * The members past the first of each run drawn since the last take: Godot's monitor counts each member.
 * @perFrame
 */
export function takeMembersPastFirst(): number {
  const members = membersPastFirst;
  membersPastFirst = 0;
  return members;
}

/**
 * three calls one hook a caster, so a view's first hook draws its runs (render_forward_clustered.cpp:2799).
 * @perFrame
 */
export function drawsInShadowRun(
  renderer: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  shadowCamera: THREE.Camera,
  depthMaterial: THREE.Material,
  material: THREE.Material,
  group: THREE.GeometryGroup | null
): boolean {
  if (isWalking || !repeatMaterialOf(material)) return false;
  noteUploaded((object as THREE.Mesh).geometry);
  if (startsNewView(renderer, shadowCamera)) walkView(renderer, object, camera, shadowCamera, depthMaterial);
  const surfaces = runSurfacesOf(object);
  return surfaces.stamp === walkedView.stamp && surfaces.groups.includes(group);
}

/**
 * three updates a caster's geometry before it calls the caster's hook (r187 `WebGLShadowMap.js:532`).
 * @perFrame
 */
function noteUploaded(geometry: THREE.BufferGeometry): void {
  if (!uploadedVersions.has(geometry)) geometry.addEventListener('dispose', forgetUpload);
  uploadedVersions.set(geometry, versionOf(geometry));
}

/** three's dispose deletes the buffers, and its next pass uploads them again. */
function forgetUpload({ target }: { target: THREE.BufferGeometry }): void {
  uploadedVersions.delete(target);
}

/**
 * A sum that grows whenever an attribute or the index changes, as three's upload reads each version.
 * @perFrame
 */
function versionOf(geometry: THREE.BufferGeometry): number {
  let version = geometry.index?.version ?? 0;
  const { attributes } = geometry;
  for (const name in attributes) {
    const attribute = attributes[name]!;
    version += 'data' in attribute ? attribute.data.version : attribute.version;
  }
  return version;
}

/**
 * Notes the frustum each `getFrustum` of `shadow` answers, as three asks for it before a view.
 * @notPerFrame a shadow is watched once
 */
function watchFrustum(shadow: THREE.LightShadow | undefined): void {
  if (!shadow || watchedShadows.has(shadow)) return;
  watchedShadows.add(shadow);
  const getFrustum = shadow.getFrustum.bind(shadow) as (face?: number) => THREE.Frustum;
  shadow.getFrustum = ((face?: number) => {
    viewFrustum = getFrustum(face);
    answeredView = -1;
    answerWalkedCulls(viewFrustum);
    return viewFrustum;
  }) as THREE.LightShadow['getFrustum'];
}

/**
 * Answers three's cull from the walk's: one cull a caster a view, and no visit of a caster a run drew.
 * @notPerFrame a frustum answers once
 */
function answerWalkedCulls(frustum: THREE.Frustum): void {
  if (answeringFrustums.has(frustum)) return;
  answeringFrustums.add(frustum);
  const cull = frustum.intersectsObject.bind(frustum);
  frustum.intersectsObject = (object) => walkedCullOf(object) ?? cull(object);
}

/**
 * Whether three's walk visits `object` in the view the walk drew, or null for three's own cull.
 * @perFrame
 */
function walkedCullOf(object: THREE.Object3D): boolean | null {
  const objectCull = objectCulls(object);
  if (objectCull.stamp !== answeredView) return null;
  return objectCull.isInView && objectCull.isThreeDrawn;
}

/** @perFrame */
function startsNewView(renderer: THREE.WebGLRenderer, camera: THREE.Camera): boolean {
  const target = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace();
  const viewport = viewportOf(renderer);
  const seen = walkedView;
  if (
    seen.camera === camera &&
    seen.target === target &&
    seen.face === face &&
    seen.viewport.equals(viewport) &&
    seen.projection.equals(camera.projectionMatrix) &&
    seen.inverse.equals(camera.matrixWorldInverse)
  )
    return false;
  seen.camera = camera;
  seen.target = target;
  seen.face = face;
  seen.viewport.copy(viewport);
  seen.projection.copy(camera.projectionMatrix);
  seen.inverse.copy(camera.matrixWorldInverse);
  seen.stamp++;
  return true;
}

/**
 * Collects the casters as three's walk tests them (r187 WebGLShadowMap.js:520-528).
 * @perFrame
 */
function walkView(
  renderer: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  shadowCamera: THREE.Camera,
  depthMaterial: THREE.Material
): void {
  let root = object;
  while (root.parent) root = root.parent;
  if (candidatesRoot !== root) collectCandidates(root);
  const layers = (shadowCamera.layers.mask & 0xfffffffe) !== 0 ? shadowCamera.layers : camera.layers;
  view.lookThrough(shadowCamera);
  view.width = renderer.domElement.width;
  const cull = viewFrustum ?? cameraFrustum(shadowCamera, frustum);
  truncate(casters, 0);
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index]!;
    if (castsInView(renderer, candidate, layers, cull, depthMaterial)) casters.push(candidate);
  }
  casters.sort(byCasterKey);
  const repeated = (repeatedByView[viewsWalked++] ??= new RepeatedDraws());
  repeated.reset();
  mergeRepeats(casters, repeated);
  noteSingleDraws();
  const side = depthMaterial.side;
  isWalking = true;
  drawInSharedView(walkedView.stamp);
  try {
    for (let index = 0; index < casters.length; index++) {
      const caster = casters[index]!;
      if (repeatedDrawOf(caster.geometry)) drawRun(renderer, caster, camera, shadowCamera, depthMaterial);
    }
  } finally {
    isWalking = false;
    drawInSharedView(null);
    depthMaterial.side = side;
  }
  answeredView = walkedView.stamp;
}

/**
 * Leaves each caster that drew in no run to three's walk.
 * @perFrame
 */
function noteSingleDraws(): void {
  for (let index = 0; index < casters.length; index++) {
    const caster = casters[index]!;
    if (!repeatedDrawOf(caster.geometry)) objectCulls(caster.object).isThreeDrawn = true;
  }
}

/**
 * The casters three's walk can reach (r187 WebGLShadowMap.js:520-528), before each view culls them.
 * @perFrame
 */
function collectCandidates(root: THREE.Object3D): void {
  candidatesRoot = root;
  truncate(candidates, 0);
  root.traverseVisible(collectCandidate);
}

/** @perFrame */
function collectCandidate(child: THREE.Object3D): void {
  const { geometry, material } = child as Partial<THREE.Mesh>;
  if (!geometry || !material || !child.castShadow) return;
  const objectCull = objectCullOf(child, geometry);
  if (!Array.isArray(material)) {
    objectCull.hasOwnDraws = !addCandidate(child, material, null, geometry) && material.visible;
    return;
  }
  const { groups } = geometry;
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index]!;
    const surface = material[group.materialIndex ?? 0];
    if (surface && !addCandidate(child, surface, group, geometry) && surface.visible)
      objectCull.hasOwnDraws = true;
  }
}

/**
 * The cull of `object`, with its pass's fields reset: a new pass may draw a scene that has changed.
 * @perFrame
 */
function objectCullOf(object: THREE.Object3D, geometry: THREE.BufferGeometry): ObjectCull {
  const objectCull = objectCulls(object);
  objectCull.stamp = -1;
  objectCull.hasOwnDraws = false;
  // A draw before three's upload keeps a vertex array with no attributes (r187 `WebGLBindingStates.js:349`).
  objectCull.isUploaded = uploadedVersions.get(geometry) === versionOf(geometry);
  return objectCull;
}

/** @perFrame */
function addCandidate(
  object: THREE.Object3D,
  material: THREE.Material,
  group: THREE.GeometryGroup | null,
  geometry: THREE.BufferGeometry
): boolean {
  if (!material.visible || !castsShadowOf(material) || !repeatMaterialOf(material)) return false;
  const candidate = (candidatePool[candidates.length] ??= {
    object,
    material,
    group,
    geometry,
    ownRepeat: new SurfaceRepeat(),
    repeat: null,
  });
  candidate.object = object;
  candidate.material = material;
  candidate.group = group;
  candidate.geometry = geometry;
  // three's pass walks from the scene it renders, the root of every caster.
  fillSurfaceFields(candidate.ownRepeat, candidate, geometry, candidatesRoot as THREE.Scene);
  candidates.push(candidate);
  return true;
}

/**
 * Whether the view draws `caster` with a transpiled caster: only such a draw reads each member's instance.
 * @perFrame
 */
function castsInView(
  renderer: THREE.WebGLRenderer,
  caster: CasterDraw,
  layers: THREE.Layers,
  cull: THREE.Frustum,
  depthMaterial: THREE.Material
): boolean {
  const { object, material } = caster;
  if (!object.layers.test(layers)) return false;
  const objectCull = objectCulls(object);
  if (objectCull.stamp !== walkedView.stamp) {
    objectCull.stamp = walkedView.stamp;
    objectCull.isInView = !object.frustumCulled || object.intersectsFrustum(cull);
    objectCull.isThreeDrawn = objectCull.hasOwnDraws;
  }
  if (!objectCull.isInView) return false;
  if (!objectCull.isUploaded || !transpiledCasterOf(renderer, material, depthMaterial, runCasterOf)) {
    objectCull.isThreeDrawn = true;
    return false;
  }
  const { geometry } = object as THREE.Mesh;
  // A merge leaves a run's geometry on its first caster: each view starts from the source.
  caster.geometry = geometry;
  fillViewFields(caster.ownRepeat, caster.group, caster.geometry, view);
  caster.repeat = caster.ownRepeat;
  return true;
}

/**
 * Draws a run through its first member's hook, and marks each member's surface as drawn.
 * @perFrame
 */
function drawRun(
  renderer: THREE.WebGLRenderer,
  first: CasterDraw,
  camera: THREE.Camera,
  shadowCamera: THREE.Camera,
  depthMaterial: THREE.Material
): void {
  const { object, geometry, group } = first;
  const { members } = repeatedDrawOf(geometry)!;
  // three passes the object as the second argument and the geometry group as the last (r187 `:548`).
  const hookGroup = group as unknown as THREE.Group;
  const hookObject = object as unknown as THREE.Scene;
  object.onBeforeShadow(renderer, hookObject, camera, shadowCamera, geometry, depthMaterial, hookGroup);
  object.onAfterShadow(renderer, hookObject, camera, shadowCamera, geometry, depthMaterial, hookGroup);
  for (let index = 0; index < members.length; index++) markRunSurface(members[index]!, group);
  membersPastFirst += members.length - 1;
}

/** @perFrame */
function markRunSurface(member: THREE.Object3D, group: THREE.GeometryGroup | null): void {
  const surfaces = runSurfacesOf(member);
  if (surfaces.stamp !== walkedView.stamp) {
    surfaces.stamp = walkedView.stamp;
    truncate(surfaces.groups, 0);
  }
  surfaces.groups.push(group);
}

/**
 * The material first, as Godot's `sort_key2` holds it (`render_forward_clustered.h:516-519`).
 * @perFrame
 */
function byCasterKey(a: CasterDraw, b: CasterDraw): number {
  if (a.material.id !== b.material.id) return a.material.id - b.material.id;
  return compareSurfaceKeys(a.ownRepeat.key, b.ownRepeat.key);
}
