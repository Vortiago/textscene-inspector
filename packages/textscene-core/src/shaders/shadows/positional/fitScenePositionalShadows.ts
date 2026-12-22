/**
 * One render's positional shadows: the omni, spot and area lights of the scene ask the viewport's
 * atlas for slots in Godot's order, and each light's shadow takes the slot it holds.
 */

import * as THREE from 'three';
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
import { omniShadowCoverage, spotShadowCoverage } from './shadowCoverage.js';
import type { PositionalLight, ViewportShadowAtlas } from './viewportShadowAtlas.js';
import { isAreaShadowLight } from './atlasAreaShadow.js';
import { isPointLight, isSpotLight } from '../isLight.js';

/** An omni, spot or area light that declared its shadow. */
type DeclaredPositionalLight = DeclaredLight<PositionalLight, PositionalShadowDeclaration>;

/**
 * The fit runs on every render, so it works in these. Each belongs to the one function that writes
 * it, and is valid until that function runs again.
 */
const declaredSet = new Set<PositionalLight>();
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
const scratchBounds = new LightBounds();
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
  const declared = declaredLights(lights, isPositionalLight, readPositionalShadowDeclaration);
  retainDeclared(atlas, declared);
  atlas.allocate(slotRequests(declared, camera), tickMsec);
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

/**
 * Frees what the atlas holds for a light that left. The set empties again, so it keeps no light.
 * @perFrame
 */
function retainDeclared(atlas: ViewportShadowAtlas, declared: readonly DeclaredPositionalLight[]): void {
  for (let index = 0; index < declared.length; index++) declaredSet.add(declared[index]!.light);
  atlas.retain(declaredSet);
  declaredSet.clear();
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
  camera: ViewingCamera
): PositionalShadowRequest<PositionalLight>[] {
  const frustum = cameraFrustum(camera, scratchFrustum);
  const requests: PositionalShadowRequest<PositionalLight>[] = [];
  for (let index = 0; index < declared.length; index++) {
    const { light, isVisible } = declared[index]!;
    const fit = shadowFitOf(light);
    const visible = isVisible && light.castShadow;
    if (visible !== fit.visible) fit.visibilityChanges++;
    fit.visible = visible;
    fit.inView = visible && frustum.intersectsBox(lightVolume(light, fit.volume));
    if (!fit.inView) continue;
    fit.request.coverage = lightCoverage(light, camera);
    requests.push(fit.request);
  }
  return requests.reverse();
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

/** An area light measures as an omni light of its coverage radius (4.7.2 `renderer_scene_cull.cpp:3573-3593`). */
function lightCoverage(light: PositionalLight, camera: ViewingCamera): number {
  const position = light.getWorldPosition(scratchPosition);
  if (isAreaShadowLight(light)) return omniShadowCoverage(position, light.shadow.coverageRadius(), camera);
  if (isPointLight(light)) return omniShadowCoverage(position, light.distance, camera);
  const direction = light.target.getWorldPosition(scratchDirection).sub(position).normalize();
  return spotShadowCoverage(position, direction, light.distance, light.angle, camera);
}

/** @perFrame */
function isPositionalLight(light: THREE.Light): light is PositionalLight {
  return isPointLight(light) || isSpotLight(light) || isAreaShadowLight(light);
}
