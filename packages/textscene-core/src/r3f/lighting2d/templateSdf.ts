import type * as THREE from 'three';
import { mutableTransform2D, type MutableTransform2D } from '../../godot/math/transform2d.js';
import { DEFAULT_SDF_OVERSIZE, type SdfSettings } from '../../godot/rendering/canvasSdf.js';
import type { CanvasSdf } from '../../shaders/canvas/canvasSdf.js';
import type { CanvasSdfRead, SdfOccluder, SdfShape } from '../../shaders/canvas/sdfShape.js';
import { onScreenInto, type TargetView } from '../canvasShader/targetView.js';
import { visibleInTree } from '../visibleInTree.js';
import { warnWithoutFloatColour } from './floatColourWarning.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { sameElements } from '../../utils/sameElements.js';
import { truncate } from '@textscene/utils/truncate';
import type { ShadowCaster } from './shadowCasterRegistry.js';

/** An occluder of the SDF, its place on screen rewritten by each render that lists it. */
interface HeldSdfOccluder {
  readonly shape: SdfShape;
  readonly onScreen: MutableTransform2D;
  /** The render that listed it last, so a stale one is dropped in one pass. */
  listedIn: number;
}

/** A canvas's SDF, drawn before the items while a shown item reads it (`renderer_viewport.cpp:397-435`). */
export class TemplateSdf implements CanvasSdfRead {
  /** Written only by `addReader`: the objects of the items whose shader calls `texture_sdf`. */
  private readonly readers = new Set<THREE.Object3D>();
  /** Written only by `addReader`: the SDF pass arrives with the first reader, kept out of the first paint. */
  private newSdf: (() => CanvasSdf) | null = null;
  /** Built by the first draw a reader asks for. */
  private sdf: CanvasSdf | null = null;
  /** Written only by `draw`: the SDF the items read, or null while no shown item reads one. */
  texture: THREE.Texture | null = null;
  /** Written only by `draw`: the `sdf_oversize` of the SDF drawn last. */
  oversize = DEFAULT_SDF_OVERSIZE;
  /** Refilled by `listOccluders` each render, from `held`. */
  private readonly occluders: SdfOccluder[] = [];
  /** Each occluder's place, kept across renders so a frame builds none. */
  private readonly held = new Map<SdfShape, HeldSdfOccluder>();
  /** What the SDF drawn last holds, so a still frame skips the redraw. */
  private drawnKey: number[] = [];
  private nextKey: number[] = [];
  private readonly drawnShapes: SdfShape[] = [];
  /** Counts the renders that list occluders. */
  private render = 0;
  /** Written only by `draw` before `drawSdf` runs. */
  private readonly pending = {
    size: null as unknown as TargetView['size'],
    settings: null as unknown as SdfSettings,
  };

  /** Lists `object`, an item whose shader calls `texture_sdf`, and answers how to take it off. */
  addReader(object: THREE.Object3D, newSdf: () => CanvasSdf): () => void {
    this.newSdf = newSdf;
    this.readers.add(object);
    return () => this.readers.delete(object);
  }

  /** Draws the SDF of `casters` on `view`, or none while no shown item reads it. */
  draw(
    gl: THREE.WebGLRenderer,
    view: TargetView,
    casters: readonly ShadowCaster[],
    settings: SdfSettings
  ): void {
    if (!this.isRead()) {
      this.texture = null;
      return;
    }
    const occluders = this.listOccluders(casters, view);
    const key = this.fillKey(view, settings, occluders);
    this.oversize = settings.oversize;
    if (this.texture && sameElements(key, this.drawnKey) && sameShapes(occluders, this.drawnShapes)) return;
    this.pending.size = view.size;
    this.pending.settings = settings;
    // A draw that throws leaves part of an SDF in the target, so no key stays kept.
    this.forget();
    withFrameStep(gl, '2D SDF', this.drawSdf, gl);
    this.nextKey = this.drawnKey;
    this.drawnKey = key;
    const { drawnShapes } = this;
    for (let index = 0; index < occluders.length; index++) drawnShapes[index] = occluders[index]!.shape;
    truncate(drawnShapes, occluders.length);
  }

  private readonly drawSdf = (gl: THREE.WebGLRenderer): void => {
    warnWithoutFloatColour(gl, 'sdf');
    const sdf = (this.sdf ??= this.newSdf!());
    sdf.draw(gl, this.pending.size, this.pending.settings, this.occluders);
    this.texture = sdf.texture;
  };

  /** Draws the SDF again at the next render: the target no longer holds it. */
  forget(): void {
    truncate(this.drawnKey, 0);
  }

  dispose(): void {
    this.sdf?.dispose();
    this.sdf = null;
    this.texture = null;
    this.held.clear();
  }

  /** Whether a reader shows: Godot draws the SDF after a frame draws an item that reads it (`:689-690`). */
  private isRead(): boolean {
    if (this.readers.size === 0) return false;
    for (const reader of this.readers) if (visibleInTree(reader)) return true;
    return false;
  }

  /** The shown casters with `sdf_collision`, on `view`. */
  private listOccluders(casters: readonly ShadowCaster[], view: TargetView): readonly SdfOccluder[] {
    const { occluders, held } = this;
    const render = ++this.render;
    let listed = 0;
    for (let index = 0; index < casters.length; index++) {
      const caster = casters[index]!;
      if (!caster.sdf || !visibleInTree(caster.object)) continue;
      let kept = held.get(caster.sdf);
      if (!kept)
        held.set(caster.sdf, (kept = { shape: caster.sdf, onScreen: mutableTransform2D(), listedIn: 0 }));
      kept.listedIn = render;
      caster.object.updateWorldMatrix(true, false);
      onScreenInto(kept.onScreen, view, caster.object);
      occluders[listed++] = kept;
    }
    truncate(occluders, listed);
    held.forEach(this.forgetUnlisted);
    return occluders;
  }

  /** Drops an occluder no listed caster holds, whose shape its caster has freed. */
  private readonly forgetUnlisted = (kept: HeldSdfOccluder, shape: SdfShape): void => {
    if (kept.listedIn !== this.render) this.held.delete(shape);
  };

  /** The numbers the SDF reads, written into the key the last miss freed. */
  private fillKey(
    view: TargetView,
    { oversize, scale }: SdfSettings,
    occluders: readonly SdfOccluder[]
  ): number[] {
    const key = this.nextKey;
    let at = 0;
    key[at++] = view.size.width;
    key[at++] = view.size.height;
    key[at++] = oversize;
    key[at++] = scale;
    for (let index = 0; index < occluders.length; index++) {
      const { a, b, c, d, tx, ty } = occluders[index]!.onScreen;
      key[at++] = a;
      key[at++] = b;
      key[at++] = c;
      key[at++] = d;
      key[at++] = tx;
      key[at++] = ty;
    }
    truncate(key, at);
    return key;
  }
}

function sameShapes(occluders: readonly SdfOccluder[], shapes: readonly SdfShape[]): boolean {
  if (occluders.length !== shapes.length) return false;
  for (let index = 0; index < shapes.length; index++)
    if (occluders[index]!.shape !== shapes[index]) return false;
  return true;
}
