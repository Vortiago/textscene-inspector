import * as THREE from 'three';
import { basisOfMatrix4, basisOrthonormalized } from '../../godot/math/basis';
import { captureTarget, SH_FLOATS, type CaptureTap } from '../../godot/rendering/lightmapCapture';
import { PROBE_CAPTURE_UPDATE_SPEED_DEFAULT } from '../../godot/scene/lightmapGi';
import { isIndexedLightmap, worldBoundsOf } from './lightmapCull';
import type { LightmapInstance } from './sceneLightmaps';

/** A GeometryInstance3D with `gi_mode` dynamic, as the cull reads it. */
export interface CaptureSubject {
  readonly links: { readonly path: string | null };
  /** Whether the cull indexes it: an instance it does not index pairs with no lightmap. */
  readonly isIndexed: boolean;
  worldBox(target: THREE.Box3): void;
}

/** `max_lightmap_captures` (render_forward_clustered.cpp:5025). */
const MAX_LIGHTMAP_CAPTURES = 2048;

/** One instance's SH: `current` follows `target` at the update speed. */
class InstanceCapture {
  readonly current = new Float32Array(SH_FLOATS);
  readonly target = new Float32Array(SH_FLOATS);
  isSet = false;
  /** The frame that last moved `current`: `last_frame_pass` (renderer_scene_cull.cpp:3115). */
  lerpedFrame: number | null = null;

  constructor(readonly requestFrame: () => void) {}

  /** `_update_instance_lightmap_captures` frees the SH of an instance with no capture (`:1713-1716`). */
  clear(): void {
    this.isSet = false;
    this.current.fill(0);
    this.target.fill(0);
  }
}

interface CapturedSubject {
  readonly subject: CaptureSubject;
  readonly capture: InstanceCapture;
  readonly isInView: boolean;
}

/** Scratch for one `step`, overwritten by the next. */
const subjectBox = new THREE.Box3();
const lightmapBox = new THREE.Box3();
const centre = new THREE.Vector3();
const local = new THREE.Vector3();
const toBounds = new THREE.Matrix4();

export class LightmapCaptures {
  private readonly captures = new Map<CaptureSubject, InstanceCapture>();
  /** The index of each instance with SH in `words`, written by `step`. */
  private readonly indices = new Map<CaptureSubject, number>();
  /** `rendering/lightmapping/probe_capture/update_speed`. */
  updateSpeed = PROBE_CAPTURE_UPDATE_SPEED_DEFAULT;
  /** `lightmap_captures`: each captured instance's SH. A new array when any word changes. */
  words: Uint32Array = new Uint32Array(0);
  private frameSeconds: number | null = null;
  private frameDelta = 0;

  /** `requestFrame` asks for a render while the subject's SH moves. */
  add(subject: CaptureSubject, requestFrame: () => void): () => void {
    this.captures.set(subject, new InstanceCapture(requestFrame));
    return () => {
      this.captures.delete(subject);
      this.indices.delete(subject);
    };
  }

  /** The instance's place in `words`, -1 for an instance with no SH. */
  indexOf(subject: CaptureSubject): number {
    return this.indices.get(subject) ?? -1;
  }

  /** Frees every instance's SH, as a scene with no LightmapGI holds none. */
  clear(): void {
    for (const capture of this.captures.values()) capture.clear();
    this.indices.clear();
    this.replaceWords(new Uint32Array(0));
  }

  /** An instance a LightmapGI bakes takes no capture (renderer_scene_cull.cpp:1709, :2818, :3115-3127). */
  step(
    lightmaps: readonly LightmapInstance[],
    isBaked: (path: string) => boolean,
    frustum: THREE.Frustum,
    frameSeconds: number
  ): void {
    this.startFrame(frameSeconds);
    const weight = Math.min(1, this.updateSpeed * this.frameDelta);
    const paired = lightmaps.filter(isPairable);
    const captured: CapturedSubject[] = [];
    for (const [subject, capture] of this.captures) {
      const taps = subject.isIndexed && !isBakedSubject(subject, isBaked) ? tapsOf(subject, paired) : [];
      if (taps.length === 0) {
        capture.clear();
        continue;
      }
      captureTarget(taps, capture.target);
      const isInView = frustum.intersectsBox(subjectBox);
      if (!capture.isSet) capture.current.set(capture.target);
      else if (isInView && capture.lerpedFrame !== frameSeconds) {
        capture.lerpedFrame = frameSeconds;
        if (lerpTowardTarget(capture, weight)) capture.requestFrame();
      }
      capture.isSet = true;
      captured.push({ subject, capture, isInView });
    }
    this.assignSlots(captured);
  }

  /** Godot gives slots to the drawn instances alone, so past the cap those in view go first. */
  private assignSlots(captured: CapturedSubject[]): void {
    if (captured.length > MAX_LIGHTMAP_CAPTURES)
      captured.sort((a, b) => Number(b.isInView) - Number(a.isInView));
    const slots = captured.slice(0, MAX_LIGHTMAP_CAPTURES);
    const words = new Float32Array(slots.length * SH_FLOATS);
    this.indices.clear();
    slots.forEach(({ subject, capture }, index) => {
      this.indices.set(subject, index);
      words.set(capture.current, index * SH_FLOATS);
    });
    this.replaceWords(new Uint32Array(words.buffer));
  }

  /** The renders of one frame, such as a probe's faces, share its delta (renderer_scene_cull.cpp:2818). */
  private startFrame(frameSeconds: number): void {
    if (frameSeconds === this.frameSeconds) return;
    this.frameDelta = this.frameSeconds === null ? 0 : frameSeconds - this.frameSeconds;
    this.frameSeconds = frameSeconds;
  }

  private replaceWords(words: Uint32Array): void {
    const isSame = words.length === this.words.length && words.every((word, i) => word === this.words[i]);
    if (!isSame) this.words = words;
  }
}

function isPairable(lightmap: LightmapInstance): boolean {
  return lightmap.captureProbes !== null && isIndexedLightmap(lightmap);
}

function isBakedSubject({ links }: CaptureSubject, isBaked: (path: string) => boolean): boolean {
  return links.path !== null && isBaked(links.path);
}

/** The lightmaps whose box meets the instance's, as the cull pairs them. */
function tapsOf(subject: CaptureSubject, lightmaps: readonly LightmapInstance[]): CaptureTap[] {
  subject.worldBox(subjectBox);
  subjectBox.getCenter(centre);
  const taps: CaptureTap[] = [];
  for (const lightmap of lightmaps) {
    if (!worldBoundsOf(lightmap, lightmapBox).intersectsBox(subjectBox)) continue;
    toBounds.copy(lightmap.object.matrixWorld).invert();
    local.copy(centre).applyMatrix4(toBounds);
    taps.push({
      interior: lightmap.interior,
      bounds: lightmap.bounds,
      probes: lightmap.captureProbes!,
      rotation: basisOrthonormalized(basisOfMatrix4(lightmap.object.matrixWorld)),
      point: { x: local.x, y: local.y, z: local.z },
    });
  }
  return taps;
}

/** `Color::lerp` of each coefficient. Whether any value moved, which a float32 fixed point ends. */
function lerpTowardTarget({ current, target }: InstanceCapture, weight: number): boolean {
  let isMoved = false;
  for (let i = 0; i < SH_FLOATS; i++) {
    const next = Math.fround(current[i]! + (target[i]! - current[i]!) * weight);
    if (next !== current[i]) isMoved = true;
    current[i] = next;
  }
  return isMoved;
}
