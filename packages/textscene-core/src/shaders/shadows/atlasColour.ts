import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { AREA_LIGHT_3D_DEFAULTS, LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import type { PositionalShadowSlot } from '../../godot/rendering/lights/positionalShadowAtlas.js';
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

/** Inclusive texel bounds keep adjacent slots disjoint. An omni pair can cross a row boundary. */
function boundsOf({ x, y, size, paraboloidStep }: PositionalShadowSlot, box: THREE.Box2): THREE.Box2 {
  const nextX = x + size * (paraboloidStep?.[0] ?? 0);
  const nextY = y + size * (paraboloidStep?.[1] ?? 0);
  box.min.set(Math.min(x, nextX), Math.min(y, nextY));
  box.max.set(Math.max(x, nextX) + size - 1, Math.max(y, nextY) + size - 1);
  return box;
}

class HeldColour {
  readonly missing = new THREE.Box2();
  build = -1;
  whole = false;
}

/** One bounding box per target covers even hidden slots without keeping old placements alive. */
export class KeptAtlasColour {
  private readonly copyOf = perObject((_target: THREE.WebGLRenderTarget) => new HeldColour());
  private readonly slot = new THREE.Box2();
  private copy!: HeldColour;
  private writes = false;
  private size = 0;

  /** @perFrame */
  begin(writesColour: boolean): void {
    const atlas = positionalShadowAtlas();
    this.copy = this.copyOf(atlas);
    this.size = atlas.width;
    this.writes = writesColour;
    const build = positionalShadowAtlasBuild();
    if (this.copy.build !== build) {
      this.copy.build = build;
      this.clear();
    }
  }

  get refill(): THREE.Box2 | null {
    return this.writes && !this.copy.missing.isEmpty() ? this.copy.missing : null;
  }

  /** @perFrame */
  touches(placement: PositionalShadowSlot): boolean {
    const refill = this.refill;
    return !!refill && (this.copy.whole || refill.intersectsBox(boundsOf(placement, this.slot)));
  }

  /** @perFrame */
  record(placement: PositionalShadowSlot): void {
    if (!this.writes && !this.copy.whole) this.copy.missing.union(boundsOf(placement, this.slot));
  }

  /**
   * A partial clear can change depth even if a later draw fails.
   * @perFrame
   */
  complete(drawn: boolean, whole: boolean): void {
    if (this.writes) {
      if (drawn) this.clear();
    } else if (whole && !this.copy.whole) {
      this.copy.whole = true;
      this.copy.missing.min.set(0, 0);
      this.copy.missing.max.set(this.size - 1, this.size - 1);
    }
  }

  /** @perFrame */
  private clear(): void {
    this.copy.missing.makeEmpty();
    this.copy.whole = false;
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
