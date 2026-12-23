import type * as THREE from 'three';
import type { FastFilterQuality, SkyOctmapLayout } from '../../../godot/rendering/environment/skyReflection';
import { VECTOR3_ZERO, type Vector3 } from '../../../godot/math/vector';
import type { ProjectSampling } from '../../uniforms/samplerState';
import type { SkyBake } from '../../../godot/rendering/environment/skyBake';
import { createSkyLayers, disposeSkyLayers, swapSkyLayerTargets, type SkyLayers } from './octmapArrays';
import { SkyLayerBaker } from './skyLayers';

/** A sky drawn into Godot's octmap for each bake of its radiance (`sky.cpp:1322`). */
export interface OctmapSky {
  /** Draws the sky over `octmap`, laid out as `layout`, with `POSITION` at `position`, read at `energy`. */
  draw(
    gl: THREE.WebGLRenderer,
    octmap: THREE.WebGLRenderTarget,
    layout: SkyOctmapLayout,
    position: Readonly<Vector3>,
    energy: number
  ): void;
  /** Keeps what the next draw reads of the radiance just baked into `layers`, absent when it reads none. */
  keepRadiance?(gl: THREE.WebGLRenderer, layers: SkyLayers): void;
  dispose(): void;
}

/** The project's filter settings a radiance bake reads, Godot's defaults where left out. */
export interface RadianceFilterSettings {
  sampling?: ProjectSampling;
  fastFilterQuality?: FastFilterQuality;
}

/** Bakes the layers again into the array the readers sample, as for a dirty sky (`sky.cpp:1273`). */
export interface RadianceInPlace {
  /** Bakes every layer at `energy`. A `key` names the texels, and the bake before keeps its layers. */
  bakeAgain(position: Readonly<Vector3>, energy: number, key?: string): void;
  /** Bakes layer 0 alone to be read at `energy`, as an incremental sky does. `filterLayer` does the rest. */
  bakeFirstLayerAgain(position: Readonly<Vector3>, energy: number): void;
  /** Filters `layer` from the last bake of layer 0. */
  filterLayer(layer: number): void;
}

/** How the first bake filters its layers, and where the sky's `POSITION` is, the origin when left out. */
interface FirstBakeSettings extends RadianceFilterSettings {
  readonly position?: Readonly<Vector3>;
}

/** A sky's radiance layers from its octmap pass, kept for a dirty render to bake again in place. */
export class OctmapRadiance implements RadianceInPlace {
  readonly layers: SkyLayers;
  private readonly baker: SkyLayerBaker;
  /** The key of the full bake `layers` hold, null for layers drawn in steps, in part or under no key. */
  private heldKey: string | null = null;
  private readonly bake: SkyBake;
  private readonly sampling: ProjectSampling | undefined;
  /** The full bake before, by key: a software WebGL bake takes 0.9 s. Freed with the radiance. */
  private kept: { layers: SkyLayers; key: string | null } | null = null;

  /** Bakes the first radiance at `energy`, `POSITION` at `position`. Disposes `octmapSky` if that fails. */
  constructor(
    private readonly gl: THREE.WebGLRenderer,
    bake: SkyBake,
    private readonly octmapSky: OctmapSky,
    energy: number,
    { sampling, fastFilterQuality, position = VECTOR3_ZERO }: FirstBakeSettings = {}
  ) {
    this.bake = bake;
    this.sampling = sampling;
    let layers: SkyLayers | undefined;
    try {
      layers = createSkyLayers(bake, sampling);
      this.baker = new SkyLayerBaker(gl, layers, bake.radianceFilter, fastFilterQuality);
    } catch (error) {
      if (layers) disposeSkyLayers(layers);
      octmapSky.dispose();
      throw error;
    }
    this.layers = layers;
    try {
      this.bakeAgain(position, energy);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  bakeAgain(position: Readonly<Vector3>, energy: number, key?: string): void {
    if (key !== undefined && this.kept?.key === key) {
      this.takeKept(key);
      return;
    }
    if (key === undefined) this.freeKept();
    else if (this.heldKey !== null) this.keepHeld();
    this.heldKey = null;
    this.baker.bakeEveryLayer(this.drawnAt(position, energy));
    this.octmapSky.keepRadiance?.(this.gl, this.layers);
    this.heldKey = key ?? null;
  }

  bakeFirstLayerAgain(position: Readonly<Vector3>, energy: number): void {
    this.heldKey = null;
    this.baker.bakeFirstLayer(this.drawnAt(position, energy));
    this.octmapSky.keepRadiance?.(this.gl, this.layers);
  }

  filterLayer(layer: number): void {
    this.baker.filterLayer(layer);
  }

  /** Frees what bakes the layers, and hands the layers to the caller, who frees them. */
  releaseLayers(): SkyLayers {
    this.freeKept();
    this.baker.dispose();
    this.octmapSky.dispose();
    return this.layers;
  }

  dispose(): void {
    disposeSkyLayers(this.releaseLayers());
  }

  /** Holds the kept layers of `key` again, and keeps the layers held until now. */
  private takeKept(key: string): void {
    const kept = this.kept!;
    swapSkyLayerTargets(this.layers, kept.layers);
    kept.key = this.heldKey;
    this.heldKey = key;
    this.octmapSky.keepRadiance?.(this.gl, this.layers);
  }

  /** Keeps the held layers under their key, and leaves the kept array, or a new one, to bake into. */
  private keepHeld(): void {
    this.kept ??= { layers: createSkyLayers(this.bake, this.sampling), key: null };
    swapSkyLayerTargets(this.layers, this.kept.layers);
    this.kept.key = this.heldKey;
  }

  private freeKept(): void {
    if (this.kept) disposeSkyLayers(this.kept.layers);
    this.kept = null;
  }

  private drawnAt(position: Readonly<Vector3>, energy: number) {
    return (octmap: THREE.WebGLRenderTarget, layout: SkyOctmapLayout) =>
      this.octmapSky.draw(this.gl, octmap, layout, position, energy);
  }
}
