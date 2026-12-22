import * as THREE from 'three';
import type { RefObject } from 'react';
import { perObject } from '@textscene/utils/perObject';
import { GODOT_EDITOR_LAYERS_MASK } from '../../../godot/scene/visualLayers';
import { ShadowCastingSetting } from '../../../godot/rendering/rendering';
import type { Rect2Value } from '../../../parser/valueParsers';
import { observeSceneCull } from '../../../r3f/sceneRenderCamera';
import type { CulledInstance } from '../../../r3f/visibilityRange/culledInstance';
import { visibleInTree } from '../../../r3f/visibleInTree';
import { cameraFrustum } from '../../../shaders/pipeline/cameraFrustum';

// All cameras that draw the scene request one update together (particles_storage.cpp:627-638).
export class ParticleView {
  private requested = false;
  private wasHidden = false;
  private seen = false;
  onFirstRequest: (() => void) | null = null;
  onCulledParent: (() => void) | null = null;
  isParent = false;
  isSubEmitter = false;
  run: { readonly inactive: boolean; setEmitting(value: boolean): void } | null = null;

  // The parent's next step can wake a sub-emitter even with no new particles.
  get asleep(): boolean {
    return !this.isSubEmitter && this.run?.inactive === true;
  }

  // Only a pose requested in this scene can cast into it. A file reload starts a new scene.
  resetRequests(): void {
    this.wasHidden = false;
    this.requested = false;
    this.seen = false;
  }

  get drawsPose(): boolean {
    return this.seen && !this.run?.inactive;
  }

  // Showing a Node3D requests one process independently of the camera (gpu_particles_3d.cpp:587-591).
  observeTreeVisibility(visible: boolean, emitting: boolean): void {
    if (!visible) this.wasHidden = true;
    else if (this.wasHidden) {
      if (this.onFirstRequest || this.run) this.request();
      else this.wasHidden = emitting;
    }
  }

  request(): void {
    this.wasHidden = false;
    this.seen = true;
    this.requested = true;
    this.start();
  }

  start(): void {
    this.onCulledParent = null;
    const start = this.onFirstRequest;
    if (!start) return;
    this.onFirstRequest = null;
    start();
  }

  // Wait for every camera before letting the target emit on its own.
  deferParent(): void {
    const defer = this.onCulledParent;
    if (!defer) return;
    this.onCulledParent = null;
    queueMicrotask(defer);
  }

  take(): boolean {
    const requested = this.requested;
    this.requested = false;
    return requested;
  }
}

type Draw = RefObject<THREE.Group | null>;
interface SpatialEmitter {
  readonly view: ParticleView;
  readonly draw: Draw;
  readonly instance: CulledInstance;
  readonly layers: number;
  readonly castShadow: number;
  readonly emitting: boolean;
}

const frustum = new THREE.Frustum();
const box = new THREE.Box3();
const clipFromLocal = new THREE.Matrix4();
const spatialViews = perObject((_scene: THREE.Scene) => ({
  views: new Set<SpatialEmitter>(),
  stop: null as (() => void) | null,
}));

export function observeSpatialEmitter(scene: THREE.Scene, emitter: SpatialEmitter): () => void {
  const registry = spatialViews(scene);
  const { views } = registry;
  views.add(emitter);
  registry.stop ??= observeSceneCull(scene, (camera) => {
    cameraFrustum(camera, frustum);
    const mask = camera.userData.cullMask ?? GODOT_EDITOR_LAYERS_MASK;
    views.forEach(cullSpatialEmitter, mask);
  });
  return () => {
    views.delete(emitter);
    if (views.size) return;
    registry.stop?.();
    registry.stop = null;
  };
}

/** @perFrame */
function cullSpatialEmitter(this: number, emitter: SpatialEmitter): void {
  const { view, draw } = emitter;
  if (!view.asleep) requestSpatialEmitter(this, emitter);
  view.deferParent();
  if (draw.current) draw.current.visible = view.drawsPose;
}

/** @perFrame */
function requestSpatialEmitter(
  mask: number,
  { instance, view, layers, castShadow, emitting }: SpatialEmitter
): void {
  const visible = instance.hasVisibleBase;
  view.observeTreeVisibility(visible, emitting);
  if (
    !visible ||
    instance.isOccluded ||
    !instance.isVisible ||
    castShadow === ShadowCastingSetting.SHADOWS_ONLY
  )
    return;
  if (mask & layers && instance.hasIndexableBounds) {
    instance.worldBox(box);
    if (frustum.intersectsBox(box)) {
      view.request();
      return;
    }
  }
  // Cull the colour draw alone. The frozen pose can still cast into the view.
  instance.isOccluded = true;
}

export function observeCanvasEmitter(
  scene: THREE.Scene,
  view: ParticleView,
  draw: Draw,
  rect: Rect2Value,
  anchor: THREE.Group
): () => void {
  return observeSceneCull(scene, (camera) => {
    if (!visibleInTree(anchor)) {
      view.deferParent();
      return;
    }
    // An initial canvas command can feed a target even outside the view (renderer_canvas_cull.cpp:1796).
    if (view.isParent && view.onFirstRequest) view.start();
    const pixels = draw.current;
    if (!pixels) return;
    if (view.asleep) {
      pixels.visible = false;
      return;
    }
    clipFromLocal
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(pixels.matrixWorld);
    const inView = canvasRectInView(clipFromLocal.elements, rect);
    pixels.visible = inView && !view.run?.inactive;
    if (inView) view.request();
  });
}

// Canvas axes are Y-down. Test the enclosing rectangle, including its border (renderer_canvas_cull.cpp:259).
function canvasRectInView(m: THREE.Matrix4Tuple, rect: Rect2Value): boolean {
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  const cx = m[0] * x - m[4] * y + m[12];
  const cy = m[1] * x - m[5] * y + m[13];
  const w = Math.abs(m[0] * rect.width) + Math.abs(m[4] * rect.height);
  const h = Math.abs(m[1] * rect.width) + Math.abs(m[5] * rect.height);
  return Math.abs(cx) <= 1 + w / 2 && Math.abs(cy) <= 1 + h / 2;
}
