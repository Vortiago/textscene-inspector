import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { AREA_LIGHT_3D_DEFAULTS, LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { searchesForBlockers } from '../../godot/rendering/lights/positionalShadow.js';
import { MIN_SHADOW_OPACITY } from '../../godot/rendering/lights/softShadowKernel.js';
import { isEngineDraw } from '../pipeline/engineDraw.js';
import { repeatedDrawOf } from '../pipeline/repeats/repeatedDraw.js';
import { atlasRead } from '../pipeline/unlitMaterials.js';
import { readDirectionalShadowDeclaration } from './directional/declaration.js';
import { isSplitSun } from './directional/splitSun.js';
import { readLightSizeDeclaration } from './lightSize.js';
import { isAtlasLight } from './positional/adoptAtlasShadow.js';
import { AtlasAreaShadow } from './positional/atlasAreaShadow.js';
import { readPositionalShadowDeclaration } from './positional/declaration.js';
import {
  needsPositionalColour,
  positionalShadowAtlas,
  positionalShadowAtlasBuild,
} from './positional/shadowAtlasTarget.js';
import { shadowPassHooks } from './shadowPassHooks.js';

/** The raw copy follows the renderer's target across views, including slots no light drew this time. */
export class KeptAtlasColour {
  private readonly copyOf = perObject((_target: THREE.WebGLRenderTarget) => ({ missing: -1 }));
  private copy!: { missing: number };
  private build = -1;
  private writes = false;
  refill = false;

  /**
   * A new target, a resize or a restored renderer starts with no held slots.
   * @perFrame
   */
  begin(writesColour: boolean): void {
    this.copy = this.copyOf(positionalShadowAtlas());
    this.build = positionalShadowAtlasBuild();
    this.writes = writesColour;
    this.refill = writesColour && this.copy.missing === this.build;
  }

  /**
   * A partial clear can change depth even if a later draw fails.
   * @perFrame
   */
  complete(drawn: boolean, redraws: number): void {
    if (!this.writes && redraws) this.copy.missing = this.build;
    if (this.refill && drawn) this.copy.missing = -1;
  }
}

/** A raw read needs the second copy of depth. Comparisons and the previewer's fog use depth alone. */
export class AtlasColour {
  directional = false;
  hasDirectional = false;
  positional = false;
  hasPositional = false;
  private lit = false;
  private readsBoth = false;
  private softLayers = 0;
  private transmittanceLayers = 0;

  // Three fills the lists before its shadow pass (r187 WebGLRenderer.js:1736-1781).
  /** @perFrame */
  select(
    lights: readonly THREE.Light[],
    scene: THREE.Scene,
    list: THREE.WebGLRenderList | undefined,
    external = false
  ): boolean {
    this.lit = !list;
    this.readsBoth = !list || external;
    this.softLayers = 0;
    this.transmittanceLayers = 0;
    this.directional = false;
    this.hasDirectional = false;
    this.positional = false;
    this.hasPositional = false;
    if (list) {
      const shadows = lights.length > 0;
      this.surfaces(list.opaque, scene.overrideMaterial, shadows);
      this.surfaces(list.transmissive, scene.overrideMaterial, shadows);
      this.surfaces(list.transparent, scene.overrideMaterial, shadows);
    }
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      if (isSplitSun(light)) {
        this.hasDirectional = true;
        if (this.readsBoth) this.directional = true;
        if (this.directional || light.shadow.intensity <= MIN_SHADOW_OPACITY) continue;
        const sun = light.parent as THREE.DirectionalLight | null;
        const soft =
          light.shadow.softShadowAngle > 0 ||
          !!(sun && readDirectionalShadowDeclaration(sun)?.drawsSoftShadow);
        this.directional = this.reads(sun ?? light, soft);
      } else if (!this.positional) {
        this.positional = this.positionalRead(light);
      }
    }
    if (this.hasPositional) this.positional = needsPositionalColour(this.positional);
    return this.lit;
  }

  /** @perFrame */
  private surfaces(
    items: readonly THREE.RenderItem[],
    override: THREE.Material | null,
    shadows: boolean
  ): void {
    if (this.lit && (!shadows || this.readsBoth)) return;
    for (let index = 0; index < items.length; index++) {
      const { object, material, geometry } = items[index]!;
      const engine = isEngineDraw(object);
      const read = atlasRead(!engine && override && material.allowOverride ? override : material);
      if (read === 'raw') {
        this.lit = true;
        this.readsBoth = true;
        return;
      }
      if (engine || read === 'unlit') continue;
      this.lit = true;
      if (!shadows || this.readsBoth) return;
      if (read === 'compare') continue;
      const maskOf = shadowPassHooks().layers;
      let layers = maskOf?.(object) ?? LIGHT_3D_DEFAULTS.cullMask;
      // Sorting has already folded the other instances out of three's list.
      const members = repeatedDrawOf(geometry)?.members;
      if (maskOf && members) {
        for (let member = 1; member < members.length; member++) layers |= maskOf(members[member]!);
      }
      if (read === 'transmittance') this.transmittanceLayers |= layers;
      else this.softLayers |= layers;
    }
  }

  /** @perFrame */
  private positionalRead(light: THREE.Light): boolean {
    if (!isAtlasLight(light) || !light.shadow.slot) return false;
    const { shadow } = light;
    this.hasPositional = true;
    if (this.readsBoth) return true;
    if (shadow.intensity <= MIN_SHADOW_OPACITY) return false;
    const defaults = shadow instanceof AtlasAreaShadow ? AREA_LIGHT_3D_DEFAULTS : LIGHT_3D_DEFAULTS;
    const declaration = readPositionalShadowDeclaration(light);
    const size = readLightSizeDeclaration(light)?.size ?? defaults.size;
    const blur = declaration?.blur ?? LIGHT_3D_DEFAULTS.shadowBlur;
    return this.reads(light, searchesForBlockers(size, blur), declaration?.cullMask);
  }

  /** @perFrame */
  private reads(light: THREE.Light, soft: boolean, mask: number = LIGHT_3D_DEFAULTS.cullMask): boolean {
    const layers = this.transmittanceLayers | (soft ? this.softLayers : 0);
    return (layers & (shadowPassHooks().cullMask?.(light) ?? mask)) !== 0;
  }
}
