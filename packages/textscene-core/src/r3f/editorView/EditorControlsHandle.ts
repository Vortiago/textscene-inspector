/**
 * The camera side of Godot-editor viewport navigation, separated from the
 * gesture translation in `GodotEditorControls.tsx`: this holds the pose, the
 * gestures only edit it.
 */

import type { Camera as R3FCamera } from '@react-three/fiber';
import * as THREE from 'three';
import { Freelook } from './freelook.js';
import { editorCameraPosition, editorCameraProjection } from './godotEditorCamera.js';
import {
  cursorCameraPosition,
  cursorFromCamera,
  cursorQuaternion,
  orthographicHeight,
  DEGENERATE_DISTANCE,
  type EditorCursor,
  type Projection,
  type ZoomRange,
} from './godotEditorCursor.js';

/** What Godot's viewport keeps of its camera while the editor runs (node_3d_editor_plugin.cpp:4823). */
export interface EditorPose {
  readonly cursor: EditorCursor;
  readonly isOrthographic: boolean;
  readonly fov: number;
  readonly near: number;
  readonly far: number;
}

/**
 * three's own duck-typing flag rather than `instanceof`: a host app (or a test
 * runner) that ends up with two copies of three in the module graph still gets
 * the right answer, and the flag is what three itself checks internally.
 */
function isPerspectiveCamera(camera: R3FCamera): camera is THREE.PerspectiveCamera {
  return 'isPerspectiveCamera' in camera && camera.isPerspectiveCamera;
}

/**
 * The orbit focus point and the editor camera, a perspective/orthographic pair. It
 * is R3F's `state.controls`: `frameSceneBounds` writes `target` and `camera.position`
 * and calls `update()`. No pose is cached, so a gesture picks up an external write.
 * Extends `THREE.EventDispatcher` because R3F's `state.controls` slot takes that type.
 */
export class EditorControlsHandle extends THREE.EventDispatcher {
  /** The orbit focus point. One persistent vector: `frameSceneBounds` copies into it. */
  readonly target = new THREE.Vector3();

  /** Godot keeps freelook per viewport, so each canvas's handle holds its own. */
  readonly freelook = new Freelook();

  /** Written only by the projection swap: one of the pair below. */
  private editorCamera: R3FCamera;
  private readonly perspectiveCamera: THREE.PerspectiveCamera;
  private orthographicCamera: THREE.OrthographicCamera | null = null;
  private aspect = 1;
  /** Written only by `onPoseChange`: each hears every pose change. */
  private readonly poseListeners = new Set<() => void>();

  constructor(
    camera: R3FCamera,
    /** Publishes a projection swap to R3F, which is what actually renders it. */
    private readonly setActiveCamera: (camera: R3FCamera) => void
  ) {
    super();
    if (!isPerspectiveCamera(camera)) {
      throw new Error(`expected a perspective editor camera, got ${camera.type}`);
    }
    this.editorCamera = camera;
    this.perspectiveCamera = camera;
  }

  /**
   * The editor camera, never an authored Camera3D: Godot keeps its editor camera
   * apart from the one it previews (`node_3d_editor_plugin.cpp:4486-4502`).
   */
  get camera(): R3FCamera {
    return this.editorCamera;
  }

  /** Whether R3F draws through a previewed Camera3D instead of the editor camera. */
  isPreviewing(rendered: R3FCamera): boolean {
    return rendered !== this.editorCamera;
  }

  setAspect(aspect: number): void {
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    this.aspect = aspect;
    this.applyProjection(this.cursor());
  }

  /** The live cursor, always re-derived from the camera and the focus point. */
  cursor(): EditorCursor {
    return cursorFromCamera(this.camera.position, this.target);
  }

  /** The perspective fov, which also sizes the orthographic frustum through `orthographicHeight`. */
  fovDegrees(): number {
    return this.perspectiveCamera.fov;
  }

  /** Sizes the orthographic frustum too, as `orthographicHeight` reads it. */
  setFov(degrees: number): void {
    this.perspectiveCamera.fov = degrees;
    this.perspectiveCamera.updateProjectionMatrix();
    this.applyProjection(this.cursor());
    this.poseChanged();
  }

  /** Sets both projections' plane, so a toggle keeps it (camera_3d.cpp:736-749). */
  setClipPlane(plane: 'near' | 'far', distance: number): void {
    for (const camera of [this.perspectiveCamera, this.orthographicCamera]) {
      if (!camera) continue;
      camera[plane] = distance;
      camera.updateProjectionMatrix();
    }
    this.poseChanged();
  }

  pose(): EditorPose {
    const { fov, near, far } = this.perspectiveCamera;
    return { cursor: this.cursor(), isOrthographic: this.isOrthographic, fov, near, far };
  }

  setPose({ cursor, isOrthographic, fov, near, far }: EditorPose): void {
    Object.assign(this.perspectiveCamera, { fov, near, far });
    this.perspectiveCamera.updateProjectionMatrix();
    if (this.isOrthographic !== isOrthographic) this.toggleProjection();
    if (this.orthographicCamera) Object.assign(this.orthographicCamera, { near, far });
    this.applyCursor(cursor);
  }

  /** The zoom range Godot derives from the camera's clip planes. */
  zoomRange(): ZoomRange {
    return { near: this.camera.near, far: this.camera.far };
  }

  /** Move the camera to a cursor: the only place a gesture's result lands. */
  applyCursor(cursor: EditorCursor): void {
    this.target.copy(cursor.target);
    if (cursor.distance > DEGENERATE_DISTANCE) {
      this.camera.position.copy(cursorCameraPosition(cursor));
      this.camera.quaternion.copy(cursorQuaternion(cursor));
    }
    this.applyProjection(cursor);
    this.camera.updateMatrixWorld();
    this.poseChanged();
  }

  /**
   * R3F's controls contract, and the second half of `frameSceneBounds`: point the
   * camera at the target. It only re-orients, since repositioning would undo the
   * framing that just wrote `camera.position`.
   */
  update(): void {
    const cursor = this.cursor();
    if (cursor.distance > DEGENERATE_DISTANCE) {
      this.camera.quaternion.copy(cursorQuaternion(cursor));
    }
    this.applyProjection(cursor);
    this.camera.updateMatrixWorld();
    this.poseChanged();
  }

  /** Calls `listener` after each move of the camera, a gesture's or a write's. Returns the removal. */
  onPoseChange(listener: () => void): () => void {
    this.poseListeners.add(listener);
    return () => void this.poseListeners.delete(listener);
  }

  private poseChanged(): void {
    this.poseListeners.forEach((listener) => listener());
  }

  /**
   * Back to the pose and the projection Godot's editor opens every scene at. A framing narrows
   * the clip planes to its node, and the opening pose is not on that node.
   */
  reset(): void {
    this.usePerspective();
    const { near, far } = editorCameraProjection();
    this.perspectiveCamera.near = near;
    this.perspectiveCamera.far = far;
    this.perspectiveCamera.updateProjectionMatrix();
    this.target.set(0, 0, 0);
    this.camera.position.set(...editorCameraPosition());
    this.update();
  }

  get isOrthographic(): boolean {
    return this.camera === this.orthographicCamera;
  }

  /**
   * Godot has no freelook in a camera preview (`node_3d_editor_plugin.cpp:1826-1829`) or in
   * orthographic view (`:2741-2742`).
   */
  canFreelook(rendered: R3FCamera): boolean {
    return !this.isPreviewing(rendered) && !this.isOrthographic;
  }

  get projection(): Projection {
    return this.isOrthographic ? 'orthographic' : 'perspective';
  }

  /** Numpad 5. */
  toggleProjection(): void {
    if (this.isOrthographic) this.usePerspective();
    else this.useOrthographic();
  }

  private usePerspective(): void {
    if (this.editorCamera === this.perspectiveCamera) return;
    const cursor = this.cursor();
    this.editorCamera = this.perspectiveCamera;
    this.freelook.setAvailable(true);
    this.setActiveCamera(this.perspectiveCamera);
    this.applyCursor(cursor);
  }

  private useOrthographic(): void {
    const perspective = this.perspectiveCamera;
    const cursor = this.cursor();
    if (!this.orthographicCamera) {
      // R3F resizes an orthographic camera into PIXEL units unless the camera
      // claims its own projection; Godot's ortho frustum is world-sized and
      // derived from the orbit radius, so `manual` opts out of that.
      const ortho: R3FCamera = new THREE.OrthographicCamera(-1, 1, 1, -1);
      ortho.manual = true;
      this.orthographicCamera = ortho;
    }
    this.orthographicCamera.near = perspective.near;
    this.orthographicCamera.far = perspective.far;
    this.editorCamera = this.orthographicCamera;
    this.freelook.setAvailable(false);
    this.setActiveCamera(this.orthographicCamera);
    this.applyCursor(cursor);
  }

  /**
   * Orthographic has no perspective divide, so pulling the eye back changes
   * nothing on screen; Godot keeps zoom working by sizing the frustum to what
   * the perspective camera would see AT the focus point.
   */
  private applyProjection(cursor: EditorCursor): void {
    const ortho = this.orthographicCamera;
    if (!ortho || this.editorCamera !== ortho) return;
    const height = orthographicHeight(cursor.distance, this.fovDegrees());
    const width = height * this.aspect;
    ortho.left = -width / 2;
    ortho.right = width / 2;
    ortho.top = height / 2;
    ortho.bottom = -height / 2;
    ortho.updateProjectionMatrix();
  }
}

/**
 * Whether the canvas draws through a previewed Camera3D instead of its editor camera. A canvas
 * with no editor controls has no preview to draw.
 */
export function isDrawingPreview(state: { camera: R3FCamera; controls: unknown }): boolean {
  return state.controls instanceof EditorControlsHandle && state.controls.isPreviewing(state.camera);
}
