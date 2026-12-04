import * as THREE from 'three';
import { hasSurface } from '../../godot/math/aabb';
import type { BasisComponents } from '../../godot/math/basis';
import { basisOrthonormalized } from '../../godot/math/basis';
import { captureTarget, SH_FLOATS, type CaptureTap } from '../../godot/rendering/lightmapCapture';
import { PROBE_CAPTURE_UPDATE_SPEED_DEFAULT } from '../../godot/scene/lightmapGi';
import { copyAabb } from '../visibilityRange/placements';
import { visibleInTree } from '../visibleInTree';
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

  constructor(readonly requestFrame: () => void) {}

  /** `_update_instance_lightmap_captures` frees the SH of an instance with no capture (`:1713-1716`). */
  clear(): void {
    this.isSet = false;
    this.current.fill(0);
    this.target.fill(0);
  }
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

  /** Holds `subject` until the returned function runs. `requestFrame` asks for a render while its SH moves. */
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

  /**
   * Steps each instance's SH for a render through `frustum`, `deltaSeconds` after the last
   * (`renderer_scene_cull.cpp:2818`, `:3115-3127`). `isBaked` answers whether a LightmapGI bakes
   * the instance at a path, which then takes no capture (`:1709`).
   */
  step(
    lightmaps: readonly LightmapInstance[],
    isBaked: (path: string) => boolean,
    frustum: THREE.Frustum,
    deltaSeconds: number
  ): void {
    const weight = Math.min(1, this.updateSpeed * deltaSeconds);
    const paired = lightmaps.filter(isPairable);
    const words = new Float32Array(Math.min(this.captures.size, MAX_LIGHTMAP_CAPTURES) * SH_FLOATS);
    this.indices.clear();
    for (const [subject, capture] of this.captures) {
      const taps = subject.isIndexed && !isBakedSubject(subject, isBaked) ? tapsOf(subject, paired) : [];
      if (taps.length === 0) {
        capture.clear();
        continue;
      }
      captureTarget(taps, capture.target);
      if (!capture.isSet) capture.current.set(capture.target);
      else if (frustum.intersectsBox(subjectBox) && lerpTowardTarget(capture, weight)) capture.requestFrame();
      capture.isSet = true;
      const index = this.indices.size;
      if (index === MAX_LIGHTMAP_CAPTURES) continue;
      this.indices.set(subject, index);
      words.set(capture.current, index * SH_FLOATS);
    }
    this.replaceWords(new Uint32Array(words.buffer, 0, this.indices.size * SH_FLOATS));
  }

  private replaceWords(words: Uint32Array): void {
    const isSame = words.length === this.words.length && words.every((word, i) => word === this.words[i]);
    if (!isSame) this.words = words;
  }
}

/** A LightmapGI the cull indexes: a visible one whose bounds have a surface (`renderer_scene_cull.cpp:1679-1681`). */
function isPairable({ bounds, object, captureProbes }: LightmapInstance): boolean {
  return captureProbes !== null && hasSurface(bounds.size) && visibleInTree(object);
}

function isBakedSubject({ links }: CaptureSubject, isBaked: (path: string) => boolean): boolean {
  return links.path !== null && isBaked(links.path);
}

/** The lightmaps whose box meets the instance's, as the cull pairs them, with its centre in each one's space. */
function tapsOf(subject: CaptureSubject, lightmaps: readonly LightmapInstance[]): CaptureTap[] {
  subject.worldBox(subjectBox);
  subjectBox.getCenter(centre);
  const taps: CaptureTap[] = [];
  for (const lightmap of lightmaps) {
    copyAabb(lightmapBox, lightmap.bounds);
    lightmapBox.applyMatrix4(lightmap.object.matrixWorld);
    if (!lightmapBox.intersectsBox(subjectBox)) continue;
    toBounds.copy(lightmap.object.matrixWorld).invert();
    local.copy(centre).applyMatrix4(toBounds);
    taps.push({
      interior: lightmap.interior,
      bounds: lightmap.bounds,
      probes: lightmap.captureProbes!,
      rotation: rotationOf(lightmap.object.matrixWorld),
      point: { x: local.x, y: local.y, z: local.z },
    });
  }
  return taps;
}

/** `transform.basis.orthonormalized()`, row-major. */
function rotationOf({ elements: e }: THREE.Matrix4): BasisComponents {
  return basisOrthonormalized([e[0]!, e[4]!, e[8]!, e[1]!, e[5]!, e[9]!, e[2]!, e[6]!, e[10]!]);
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
