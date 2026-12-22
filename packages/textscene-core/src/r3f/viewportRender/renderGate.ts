/**
 * Which offscreen viewport passes render in a frame, and what each render clears. It follows
 * `RendererViewport::draw_viewports`: a viewport renders by its update mode (`renderer_viewport.cpp:769-813`),
 * and a render clears by its clear mode (`:373-378`).
 */
import * as THREE from 'three';
import { SubViewportClearMode, SubViewportUpdateMode } from '../../godot/scene/viewport';
import type { UpdateGate } from './viewportGate.js';
import { BLACK } from '../offscreen/draw.js';

/** One pass as the gate sees it. */
export interface GatedPass {
  id: string;
  /** The effective mode: a SubViewportContainer parent has already replaced the authored one. */
  updateMode: number;
  /** The viewport this pass sits in, null for the root viewport. */
  enclosingId: string | null;
  /** The renders of the target, read when the gate decides a frame. */
  state: { readonly hasRendered: boolean };
}

/** What the gate knows of a frame beyond its passes. */
export interface GateFrame {
  /**
   * Frames since the scene load completed, 0 before. Frame 1 is the first frame after the load,
   * where a ONCE viewport renders.
   */
  index: number;
  /** The passes whose target was sampled since their last render. */
  sampledIds: ReadonlySet<string>;
}

/** Written only by `renderingPassIds`, and valid until its next call. */
const passesById = new Map<string, GatedPass>();
const renderingByPassId = new Map<string, boolean>();
const renderingIds = new Set<string>();

/**
 * A viewport with no pass renders, as the root does, so a WHEN_PARENT_VISIBLE pass under it renders too.
 * @perFrame
 */
export function renderingPassIds(passes: readonly GatedPass[], frame: GateFrame): ReadonlySet<string> {
  passesById.clear();
  renderingByPassId.clear();
  renderingIds.clear();
  for (let index = 0; index < passes.length; index++) passesById.set(passes[index]!.id, passes[index]!);
  for (let index = 0; index < passes.length; index++) {
    if (renders(passes[index]!, frame)) renderingIds.add(passes[index]!.id);
  }
  return renderingIds;
}

/** @perFrame */
function renders(pass: GatedPass, frame: GateFrame): boolean {
  const known = renderingByPassId.get(pass.id);
  if (known !== undefined) return known;
  const result = rendersByMode(pass, frame);
  renderingByPassId.set(pass.id, result);
  return result;
}

/** @perFrame */
function rendersByMode(pass: GatedPass, frame: GateFrame): boolean {
  switch (pass.updateMode) {
    case SubViewportUpdateMode.DISABLED:
      return false;
    case SubViewportUpdateMode.ONCE:
      return frame.index >= 1 && !pass.state.hasRendered;
    case SubViewportUpdateMode.WHEN_VISIBLE:
      return frame.sampledIds.has(pass.id);
    case SubViewportUpdateMode.WHEN_PARENT_VISIBLE: {
      const enclosing = pass.enclosingId === null ? undefined : passesById.get(pass.enclosingId);
      return enclosing === undefined || renders(enclosing, frame);
    }
    default:
      return true;
  }
}

/** The clear one render makes. */
export interface RenderClear {
  /** Whether the render clears its target first. */
  clears: boolean;
  /**
   * The colour a clear writes, and the colour a 3D render paints its background with. A render
   * that does not clear paints the colour of the last clear, or opaque black where there was none:
   * the target's clear colour is only set by a clear (`texture_storage.h:446`, `color.h:251-252`).
   */
  color: THREE.Color;
}

/** A viewport keeps its spent ONCE modes across a resize (renderer_viewport.cpp:920). */
export class TargetRenderState {
  private hasRenderedOnce = false;
  private lastClearMode: number | null = null;
  private isOnceClearPending = true;
  private lastClearColor: THREE.Color | null = null;

  /** Whether the viewport has rendered since its update mode was last set. */
  get hasRendered(): boolean {
    return this.hasRenderedOnce;
  }

  /** What a render under `clearMode` clears. `finishRender` counts it. `projectClearColor` is linear. */
  beginRender(clearMode: number, projectClearColor: THREE.Color): RenderClear {
    if (clearMode !== this.lastClearMode) {
      this.lastClearMode = clearMode;
      this.isOnceClearPending = true;
    }
    const clears =
      clearMode === SubViewportClearMode.ALWAYS ||
      (clearMode === SubViewportClearMode.ONCE && this.isOnceClearPending);
    return { clears, color: clears ? projectClearColor : (this.lastClearColor ?? BLACK) };
  }

  /** Counts the render that `clear` was begun for. A render that throws leaves its ONCE modes armed. */
  finishRender(clear: RenderClear): void {
    this.hasRenderedOnce = true;
    if (!clear.clears) return;
    this.isOnceClearPending = false;
    (this.lastClearColor ??= new THREE.Color()).copy(clear.color);
  }

  /** Arms a ONCE clear again, as setting the clear mode does (`renderer_viewport.cpp:1113-1118`). */
  rearmClear(): void {
    this.isOnceClearPending = true;
  }

  /** Arms a ONCE update mode again, as setting the update mode does (`viewport.cpp:5475-5478`). */
  rearm(): void {
    this.hasRenderedOnce = false;
  }
}

/** What the orchestrator reads of a SubViewport to decide whether its pass renders. */
export interface PassGate extends UpdateGate {
  /** The renders of the pass's target. The pass's `render` counts each one. */
  state: TargetRenderState;
  /** Whether a consumer samples the target now. */
  isSampled(): boolean;
}

/** The gate of a pass with `gate`'s mode, whose `render` counts in `state`. */
export function passGate(
  gate: UpdateGate,
  state: TargetRenderState,
  isSampled: () => boolean = () => false
): PassGate {
  return { ...gate, state, isSampled };
}

/**
 * The frame count and the sampled marks of the passes one orchestrator drives, for one scene.
 * Written only by the orchestrator.
 */
export class GateClock {
  private index = 0;
  private readonly sampled = new Set<string>();

  /**
   * `startsUnloaded` makes the first frame count as unloaded, for a clock made for a new scene:
   * its assets have not registered as pending yet.
   */
  constructor(private startsUnloaded = false) {}

  /** Starts a frame. The count runs only while the scene is loaded, so frame 1 follows the load. */
  begin(isLoaded: boolean): GateFrame {
    if (isLoaded && !this.startsUnloaded) this.index++;
    this.startsUnloaded = false;
    return { index: this.index, sampledIds: this.sampled };
  }

  /** Spends the mark of a pass that rendered: its target must be sampled again to render again. */
  spend(id: string): void {
    this.sampled.delete(id);
  }

  /** Marks a target a consumer samples in the frame that ends. Godot marks none before frame 1. */
  mark(id: string): void {
    if (this.index >= 1) this.sampled.add(id);
  }

  /** Forgets the marks of passes that are gone, so a mark never outlives its pass. */
  prune(isRegistered: (id: string) => boolean): void {
    for (const id of this.sampled) if (!isRegistered(id)) this.sampled.delete(id);
  }
}
