import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { AREA_LIGHT_3D_DEFAULTS, LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import type { PositionalShadowSlot } from '../../godot/rendering/lights/positionalShadowAtlas.js';
import { searchesForBlockers } from '../../godot/rendering/lights/positionalShadow.js';
import { MIN_SHADOW_OPACITY } from '../../godot/rendering/lights/softShadowKernel.js';
import { drawnMaterialOf } from '../pipeline/debugSurfaces.js';
import { isEngineDraw } from '../pipeline/engineDraw.js';
import { repeatedDrawOf } from '../pipeline/repeats/repeatedDraw.js';
import { atlasRead } from '../pipeline/unlitMaterials.js';
import { readDirectionalShadowDeclaration } from './directional/declaration.js';
import { isSplitSun } from './directional/splitSun.js';
import { readLightSizeDeclaration } from './lightSize.js';
import { isAtlasLight, type AtlasLight } from './positional/adoptAtlasShadow.js';
import { AtlasAreaShadow } from './positional/atlasAreaShadow.js';
import { readPositionalShadowDeclaration } from './positional/declaration.js';
import { positionalShadowAtlas, positionalShadowAtlasBuild } from './positional/shadowAtlasTarget.js';
import { shadowPassHooks } from './shadowPassHooks.js';

/** Inclusive texel bounds keep adjacent slots disjoint. An omni pair can cross a row boundary. */
function boundsOf({ x, y, size, paraboloidStep }: PositionalShadowSlot, box: THREE.Box2): THREE.Box2 {
  const nextX = x + size * (paraboloidStep?.[0] ?? 0);
  const nextY = y + size * (paraboloidStep?.[1] ?? 0);
  box.min.set(Math.min(x, nextX), Math.min(y, nextY));
  box.max.set(Math.max(x, nextX) + size - 1, Math.max(y, nextY) + size - 1);
  return box;
}

/** @perFrame */
function touchesSquare(area: THREE.Box2, x: number, y: number, side: number): boolean {
  return area.min.x < x + side && area.max.x >= x && area.min.y < y + side && area.max.y >= y;
}

class HeldColour {
  readonly missing = new THREE.Box2();
  build = -1;
  isWholeMissing = false;
  depthWrites = 0;
}

/** One bounding box per target covers even hidden slots without keeping old placements alive. */
export class KeptAtlasColour {
  private readonly copyOf: (target: THREE.WebGLRenderTarget) => HeldColour;
  private readonly pending = new THREE.Box2();
  private started = 0;
  private readonly slot = new THREE.Box2();
  private copy!: HeldColour;
  private writesColour = false;
  private size = 0;

  constructor(shared?: KeptAtlasColour) {
    this.copyOf = shared?.copyOf ?? perObject((_target: THREE.WebGLRenderTarget) => new HeldColour());
  }

  /** @perFrame */
  begin(writesColour: boolean): void {
    const atlas = positionalShadowAtlas();
    this.copy = this.copyOf(atlas);
    this.pending.makeEmpty();
    this.started = this.copy.depthWrites;
    this.size = atlas.width;
    this.writesColour = writesColour;
    const build = positionalShadowAtlasBuild();
    if (this.copy.build !== build) {
      this.copy.build = build;
      this.clear();
    }
  }

  get refill(): THREE.Box2 | null {
    return this.writesColour && !this.copy.missing.isEmpty() ? this.copy.missing : null;
  }

  /** @perFrame */
  touches(placement: PositionalShadowSlot, cube = false): boolean {
    const refill = this.refill;
    if (!refill) return false;
    if (this.copy.isWholeMissing) return true;
    const { x, y, size, paraboloidStep } = placement;
    // Only cube copies use the exact slot squares. Dual Paraboloid uses dualParaboloidRect's inset stride.
    if (cube && paraboloidStep?.[1]) {
      return (
        touchesSquare(refill, x, y, size) ||
        touchesSquare(refill, x + size * paraboloidStep[0], y + size * paraboloidStep[1], size)
      );
    }
    return refill.intersectsBox(boundsOf(placement, this.slot));
  }

  /** @perFrame */
  record(placement: PositionalShadowSlot): void {
    if (!this.writesColour) this.pending.union(boundsOf(placement, this.slot));
  }

  /**
   * A partial clear can change depth even if a later draw fails.
   * @perFrame
   */
  complete(didDraw: boolean, clearsWhole: boolean): void {
    // A nested render can write depth after our refill, or refill before our last write.
    if (this.writesColour) {
      if (didDraw && this.started === this.copy.depthWrites) this.clear();
    } else if (clearsWhole || !this.pending.isEmpty()) {
      this.copy.depthWrites++;
      if (clearsWhole) {
        this.copy.isWholeMissing = true;
        this.copy.missing.min.set(0, 0);
        this.copy.missing.max.set(this.size - 1, this.size - 1);
      } else this.copy.missing.union(this.pending);
    }
  }

  /** @perFrame */
  private clear(): void {
    this.copy.missing.makeEmpty();
    this.copy.isWholeMissing = false;
  }
}

/** A raw read needs the second copy of depth. Comparisons and the previewer's fog use depth alone. */
export class AtlasColour {
  writesDirectionalColour = false;
  hasDirectional = false;
  writesPositionalColour = false;
  hasPositional = false;
  private isLit = false;
  private readsBoth = false;
  private softLayers = 0;
  private transmittanceLayers = 0;

  // Three fills the lists before its shadow pass (r187 WebGLRenderer.js:1736-1781).
  /** @perFrame */
  select(
    lights: readonly THREE.Light[],
    scene: THREE.Scene,
    list: THREE.WebGLRenderList | undefined,
    hasExternalReaders = false
  ): boolean {
    this.isLit = !list;
    this.readsBoth = !list || hasExternalReaders;
    this.softLayers = 0;
    this.transmittanceLayers = 0;
    this.writesDirectionalColour = false;
    this.hasDirectional = false;
    this.writesPositionalColour = false;
    this.hasPositional = false;
    if (list) {
      const hasShadows = lights.length > 0;
      this.surfaces(list.opaque, scene.overrideMaterial, hasShadows);
      this.surfaces(list.transmissive, scene.overrideMaterial, hasShadows);
      this.surfaces(list.transparent, scene.overrideMaterial, hasShadows);
    }
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      if (isSplitSun(light)) {
        this.hasDirectional = true;
        if (this.readsBoth) this.writesDirectionalColour = true;
        if (this.writesDirectionalColour || light.shadow.intensity <= MIN_SHADOW_OPACITY) continue;
        const sun = light.parent as THREE.DirectionalLight | null;
        const hasSoftShadow =
          light.shadow.softShadowAngle > 0 ||
          !!(sun && readDirectionalShadowDeclaration(sun)?.drawsSoftShadow);
        this.writesDirectionalColour = this.reads(sun ?? light, hasSoftShadow);
      } else if (!this.writesPositionalColour && isAtlasLight(light) && light.shadow.slot) {
        this.hasPositional = true;
        this.writesPositionalColour = this.positionalRead(light);
      }
    }
    return this.isLit;
  }

  /** @perFrame */
  private surfaces(
    items: readonly THREE.RenderItem[],
    override: THREE.Material | null,
    hasShadows: boolean
  ): void {
    if (this.isLit && (!hasShadows || this.readsBoth)) return;
    for (let index = 0; index < items.length; index++) {
      const { object, material, geometry } = items[index]!;
      const drawsForEngine = isEngineDraw(object);
      const read = atlasRead(
        !drawsForEngine && override && material.allowOverride ? override : drawnMaterialOf(material)
      );
      if (read === 'raw') {
        this.isLit = true;
        this.readsBoth = true;
        return;
      }
      if (drawsForEngine || read === 'unlit') continue;
      this.isLit = true;
      if (!hasShadows || this.readsBoth) return;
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
  private positionalRead(light: AtlasLight): boolean {
    const { shadow } = light;
    if (this.readsBoth) return true;
    if (shadow.intensity <= MIN_SHADOW_OPACITY) return false;
    const defaults = shadow instanceof AtlasAreaShadow ? AREA_LIGHT_3D_DEFAULTS : LIGHT_3D_DEFAULTS;
    const declaration = readPositionalShadowDeclaration(light);
    const size = readLightSizeDeclaration(light)?.size ?? defaults.size;
    const blur = declaration?.blur ?? LIGHT_3D_DEFAULTS.shadowBlur;
    return this.reads(light, searchesForBlockers(size, blur), declaration?.cullMask);
  }

  /** @perFrame */
  private reads(
    light: THREE.Light,
    hasSoftShadow: boolean,
    mask: number = LIGHT_3D_DEFAULTS.cullMask
  ): boolean {
    const layers = this.transmittanceLayers | (hasSoftShadow ? this.softLayers : 0);
    return (layers & (shadowPassHooks().cullMask?.(light) ?? mask)) !== 0;
  }
}
