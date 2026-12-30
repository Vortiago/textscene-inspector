/**
 * One render's positional shadows: the omni, spot and area lights of the scene ask the viewport's
 * atlas for slots in Godot's order, and each light's shadow takes the slot it holds.
 */

import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { perObject } from '@textscene/utils/perObject';
import { DEFAULT_TIGHTER_SHADOW_CASTER_CULLING } from '../../../godot/rendering/lights/shadowCasterCull.js';
import { transformBox } from '../../pipeline/transformBox.js';
import { positionalLightBounds } from '../../../godot/rendering/lights/positionalShadow.js';
import { LightBounds } from '../../../godot/rendering/lights/lightBounds.js';
import type { PositionalShadowRequest } from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { isViewingCamera, type ViewingCamera } from '../directional/fitDirectionalShadowBox.js';
import { cameraFrustum } from '../../pipeline/cameraFrustum';
import { declaredLights, type DeclaredLight, type SceneLight } from '../directional/lightLists.js';
import { readPositionalShadowDeclaration, type PositionalShadowDeclaration } from './declaration.js';
import { adoptAtlasShadow } from './adoptAtlasShadow.js';
import { fitPositionalShadow } from './fitPositionalShadow.js';
import { ShadowCoverage } from './shadowCoverage.js';
import type { PositionalLight, ViewportShadowAtlas } from './viewportShadowAtlas.js';
import { isAreaShadowLight } from './atlasAreaShadow.js';
import { isPointLight, isSpotLight } from '../isLight.js';

/** An omni, spot or area light that declared its shadow. */
type DeclaredPositionalLight = DeclaredLight<PositionalLight, PositionalShadowDeclaration>;

/** Each viewport keeps these lists until its next fit. */
const inputsOf = perObject((_atlas: ViewportShadowAtlas) => ({
  declared: [] as DeclaredPositionalLight[],
  requests: [] as PositionalShadowRequest<PositionalLight>[],
  retained: new Set<PositionalLight>(),
  coverage: new ShadowCoverage(),
}));
// slotRequests overwrites the frustum once per camera, before visiting the lights.
const scratchFrustum = new THREE.Frustum();
export const shadowFitOf = perObject((light: PositionalLight) => ({
  request: { owner: light, isOmni: isPointLight(light), coverage: 0 },
  volume: new THREE.Box3(),
  fitted: false,
  visible: false,
  inView: false,
  visibilityChanges: 0,
  tighter: DEFAULT_TIGHTER_SHADOW_CASTER_CULLING,
  owners: 0,
}));
// localBounds overwrites these per light. lightVolume copies them before the next call.
const scratchBounds = new LightBounds();
// measureCoverage overwrites the position per light and the direction per spot light.
const scratchPosition = new THREE.Vector3();
const scratchDirection = new THREE.Vector3();

/**
 * Allocates and fits every declared light among `lights`, the scene's lights, for the render
 * through `camera`. A camera without a depth range fits nothing. `tickMsec` is the render's clock.
 * @perFrame
 */
export function fitScenePositionalShadows(
  lights: readonly SceneLight[],
  camera: THREE.Camera,
  atlas: ViewportShadowAtlas,
  tickMsec: number,
  tighterCasterCulling = DEFAULT_TIGHTER_SHADOW_CASTER_CULLING
): void {
  if (!isViewingCamera(camera)) return;
  const { declared, requests, retained, coverage } = inputsOf(atlas);
  declaredLights(lights, isPositionalLight, readPositionalShadowDeclaration, declared);
  retainDeclared(atlas, declared, retained);
  slotRequests(declared, camera, requests, coverage);
  atlas.allocate(requests, tickMsec);
  for (let index = 0; index < declared.length; index++) {
    const { light, declaration } = declared[index]!;
    const fit = shadowFitOf(light);
    fit.fitted = true;
    fit.owners = atlas.ownerCount;
    fit.tighter = tighterCasterCulling;
    const atlasLight = adoptAtlasShadow(light);
    if (isPointLight(atlasLight)) atlas.bindShadow(atlasLight.shadow);
    fitPositionalShadow(atlasLight, atlas.slot(light), declaration);
  }
}

/** @perFrame */
function retainDeclared(
  atlas: ViewportShadowAtlas,
  declared: readonly DeclaredPositionalLight[],
  retained: Set<PositionalLight>
): void {
  let changed = retained.size !== declared.length;
  for (let i = 0; !changed && i < declared.length; i++) changed = !retained.has(declared[i]!.light);
  if (changed) {
    retained.clear();
    for (let i = 0; i < declared.length; i++) retained.add(declared[i]!.light);
  }
  atlas.retain(retained);
}

/**
 * The lights the cull hands the atlas: visible, casting, and with a volume inside the camera's
 * frustum (`renderer_scene_cull.cpp:2853-2860`, `:3401`). They ask last-created first. A scene's
 * instances enter the renderer's list at its head (`core/templates/self_list.h:45-60`,
 * `renderer_scene_cull.cpp:531`), so the cull meets them in reverse tree order.
 * @perFrame
 */
function slotRequests(
  declared: readonly DeclaredPositionalLight[],
  camera: ViewingCamera,
  requests: PositionalShadowRequest<PositionalLight>[],
  coverage: ShadowCoverage
): void {
  const frustum = cameraFrustum(camera, scratchFrustum);
  let count = 0;
  for (let index = declared.length - 1; index >= 0; index--) {
    const { light, isVisible, isVisibleInTree } = declared[index]!;
    const fit = shadowFitOf(light);
    const visible = isVisibleInTree && light.castShadow;
    if (visible !== fit.visible) fit.visibilityChanges++;
    fit.visible = visible;
    fit.inView = visible && isVisible && frustum.intersectsBox(lightVolume(light, fit.volume));
    if (!fit.inView) continue;
    if (count === 0) coverage.set(camera);
    measureCoverage(fit.request, coverage);
    requests[count++] = fit.request;
  }
  truncate(requests, count);
}

/**
 * The light's volume in world space: Godot's local box, transformed and boxed again.
 * @perFrame
 */
function lightVolume(light: PositionalLight, volume: THREE.Box3): THREE.Box3 {
  const { min, max } = localBounds(light);
  volume.min.set(min[0], min[1], min[2]);
  volume.max.set(max[0], max[1], max[2]);
  return transformBox(volume, light.matrixWorld);
}

function localBounds(light: PositionalLight): LightBounds {
  if (isAreaShadowLight(light)) return light.shadow.bounds(scratchBounds);
  const spotAngle = isSpotLight(light) ? light.angle : null;
  return positionalLightBounds(light.distance, spotAngle, scratchBounds);
}

/**
 * 4.7.2 renderer_scene_cull.cpp:3573-3593
 * @perFrame
 */
function measureCoverage(request: PositionalShadowRequest<PositionalLight>, coverage: ShadowCoverage): void {
  const light = request.owner;
  const position = light.getWorldPosition(scratchPosition);
  if (isAreaShadowLight(light)) return coverage.omni(position, light.shadow.coverageRadius(), request);
  if (isPointLight(light)) return coverage.omni(position, light.distance, request);
  const direction = light.target.getWorldPosition(scratchDirection).sub(position).normalize();
  coverage.spot(position, direction, light.distance, light.angle, request);
}

/** @perFrame */
function isPositionalLight(light: THREE.Light): light is PositionalLight {
  return isPointLight(light) || isSpotLight(light) || isAreaShadowLight(light);
}
