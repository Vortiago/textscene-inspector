import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import {
  GLES3_LIGHT_DATA_ROW as ROW,
  GLES3_LIGHT_DATA_WORDS as ROW_WORDS,
} from '../../../godot/rendering/lightData.js';
import { MAX_LIGHTS_PER_OBJECT, MAX_RENDERABLE_LIGHTS } from '../../../godot/rendering/forwardLimits.js';
import {
  PairingBounds,
  objectLightScore,
  ObjectLights,
} from '../../../godot/rendering/lights/objectLights.js';
import { cameraFrustum } from '../../pipeline/cameraFrustum.js';
import { BlockWords, SLOT_WORDS } from '../../uniforms/uniformBlock.js';
import { growBoxes, lightBox, writeLightRow, type PositionalLight } from '../positionalLights.js';

/** The row of a light the render does not show. */
const NO_ROW = -1;

/** Scratch of one call, overwritten by the next. */
const frustum = new THREE.Frustum();
const packedRow = new BlockWords(ROW_WORDS / SLOT_WORDS);

// A change of camera or energy can change the rows and scores while the same lights still reach the box.
class Candidates {
  readonly box = new THREE.Box3();
  readonly bounds = new PairingBounds();
  readonly lights = new Int32Array(MAX_RENDERABLE_LIGHTS);
  layers = 0;
  lightsBefore = 0;
  revision = -1;
  count = 0;
}

/** Scratch for the box of a light while the render reads its bounds. */
const current = new THREE.Box3();

/** The omni or the spot lights of one render: the rows its programs read, and the rows of one object. */
export class RenderedLights {
  /** `OmniLightData` or `SpotLightData`, which every draw of the render binds. */
  readonly words = new BlockWords((MAX_RENDERABLE_LIGHTS * ROW_WORDS) / SLOT_WORDS);
  /** The rows of the last object paired, of which the first `count` hold. */
  readonly indices: number[] = new Array<number>(MAX_LIGHTS_PER_OBJECT).fill(0);
  count = 0;
  /** A slot can outlive a scene. Keep only the numbers that a later object needs for pairing. */
  private readonly masks: number[] = [];
  private readonly energies: number[] = [];
  private readonly ranges: number[] = [];
  private readonly ranks: number[] = [];
  private readonly boxes: THREE.Box3[] = [];
  private readonly bounds: PairingBounds[] = [];
  private readonly rowOf: number[] = [];
  private readonly sceneIndexOf: number[] = [];
  /** The lights in the order an object before them all pairs with them. */
  private readonly ranked: number[] = [];
  private readonly kept = new ObjectLights();
  private readonly candidates = perObject((_box: THREE.Box3) => new Candidates());
  private reachRevision = 0;

  constructor(private readonly holds: (light: PositionalLight) => boolean) {}

  /**
   * Takes the lights a render through `camera` shows, last in the scene first.
   * @perFrame
   */
  show(lights: readonly PositionalLight[], camera: THREE.Camera): void {
    cameraFrustum(camera, frustum);
    const previous = this.ranked.length;
    let count = 0;
    let rowCount = 0;
    // renderer_scene_cull.cpp:531
    for (let index = lights.length - 1; index >= 0; index--) {
      const light = lights[index]!;
      if (!this.holds(light)) continue;
      const box = this.boxes[count] ?? growBoxes(this.boxes);
      const rank = light.pairingRank ?? count;
      lightBox(light, current);
      if (
        !current.equals(box) ||
        this.sceneIndexOf[count] !== index ||
        this.masks[count] !== light.cullMask ||
        this.ranks[count] !== rank
      )
        this.reachRevision++;
      box.copy(current);
      (this.bounds[count] ??= new PairingBounds()).set(box);
      const isShown = rowCount < MAX_RENDERABLE_LIGHTS && !isFadedOut(light) && frustum.intersectsBox(box);
      this.rowOf[count] = isShown ? rowCount : NO_ROW;
      this.sceneIndexOf[count] = index;
      this.ranked[count] = count;
      this.masks[count] = light.cullMask;
      this.energies[count] = light.lightEnergy ?? Math.abs(light.energy);
      this.ranges[count] = light.range;
      this.ranks[count] = rank;
      count++;
      if (isShown) this.write(light, camera.matrixWorldInverse, rowCount++);
    }
    if (previous !== count) this.reachRevision++;
    truncate(this.ranked, count);
    if (count > MAX_LIGHTS_PER_OBJECT) this.ranked.sort(this.byRank);
    this.words.commitChanges();
  }

  /**
   * Picks the lights of the object in `box` on `layers`, which `lightsBefore` lights precede in the scene.
   * @perFrame renderer_scene_cull.cpp:178-181, 2959-3036, rasterizer_scene_gles3.cpp:1331-1378
   */
  pairWith(box: THREE.Box3, layers: number, lightsBefore: number): void {
    if (this.ranked.length === 0) {
      this.count = 0;
      return;
    }
    const { kept } = this;
    const candidates = this.candidates(box);
    if (
      candidates.revision !== this.reachRevision ||
      candidates.layers !== layers ||
      candidates.lightsBefore !== lightsBefore ||
      !candidates.box.equals(box)
    )
      this.gather(candidates, box, layers, lightsBefore);
    // A change of energy can affect which eight lights the object keeps.
    const { count, lights } = candidates;
    if (count <= MAX_LIGHTS_PER_OBJECT) return this.select(lights, count);
    kept.clear();
    for (let slot = 0; slot < count; slot++) {
      const light = lights[slot]!;
      kept.offer(
        light,
        objectLightScore(box, this.boxes[light]!, this.ranges[light]!, this.energies[light]!)
      );
    }
    this.select(kept.lights, kept.count);
  }

  private gather(candidates: Candidates, box: THREE.Box3, layers: number, lightsBefore: number): void {
    const { ranked, sceneIndexOf } = this;
    candidates.box.copy(box);
    candidates.bounds.set(box);
    candidates.layers = layers;
    candidates.lightsBefore = lightsBefore;
    candidates.count = 0;
    for (let index = 0; index < ranked.length; index++) {
      const light = ranked[index]!;
      if (sceneIndexOf[light]! >= lightsBefore) this.offer(candidates, light);
    }
    if (lightsBefore > 0)
      for (let light = 0; light < ranked.length; light++)
        if (sceneIndexOf[light]! < lightsBefore) this.offer(candidates, light);
    candidates.revision = this.reachRevision;
  }

  private select(lights: Int32Array, count: number): void {
    this.count = 0;
    for (let slot = 0; slot < count; slot++) {
      const row = this.rowOf[lights[slot]!]!;
      if (row !== NO_ROW) this.indices[this.count++] = row;
    }
  }

  private readonly byRank = (a: number, b: number): number => this.ranks[a]! - this.ranks[b]!;

  private offer(target: Candidates, index: number): void {
    if (
      target.count < MAX_RENDERABLE_LIGHTS &&
      this.masks[index]! & target.layers &&
      this.bounds[index]!.overlaps(target.bounds)
    )
      target.lights[target.count++] = index;
  }

  private write(light: PositionalLight, view: THREE.Matrix4, row: number): void {
    writeLightRow(light, view, packedRow, ROW, 0);
    for (let word = 0; word < ROW_WORDS; word++)
      this.words.setWord(row * ROW_WORDS + word, packedRow.words[word]!);
  }
}

/** Past its fade a light takes no row, while one of no energy does. */
function isFadedOut({ energy, lightEnergy = 0 }: PositionalLight): boolean {
  // rasterizer_scene_gles3.cpp:1791-1800
  return energy === 0 && lightEnergy !== 0;
}
