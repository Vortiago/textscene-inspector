import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import {
  GLES3_LIGHT_DATA_ROW as ROW,
  GLES3_LIGHT_DATA_WORDS as ROW_WORDS,
} from '../../../godot/rendering/lightData.js';
import { MAX_LIGHTS_PER_OBJECT, MAX_RENDERABLE_LIGHTS } from '../../../godot/rendering/forwardLimits.js';
import {
  boxesOverlap,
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

/** The omni or the spot lights of one render: the rows its programs read, and the rows of one object. */
export class RenderedLights {
  /** `OmniLightData` or `SpotLightData`, which every draw of the render binds. */
  readonly words = new BlockWords((MAX_RENDERABLE_LIGHTS * ROW_WORDS) / SLOT_WORDS);
  readonly wordsOf = (): BlockWords => this.words;
  /** The rows of the last object paired, of which the first `count` hold. */
  readonly indices: number[] = new Array<number>(MAX_LIGHTS_PER_OBJECT).fill(0);
  count = 0;
  /** A slot can outlive a scene. Keep only the numbers that a later object needs for pairing. */
  private readonly masks: number[] = [];
  private readonly energies: number[] = [];
  private readonly ranges: number[] = [];
  private readonly ranks: number[] = [];
  private readonly boxes: THREE.Box3[] = [];
  private readonly rowOf: number[] = [];
  private readonly sceneIndexOf: number[] = [];
  /** The lights in the order an object before them all pairs with them. */
  private readonly ranked: number[] = [];
  private readonly kept = new ObjectLights();
  /** Written only by `pairWith` and `offer`: how many lights reach the object. */
  private reaching = 0;

  constructor(private readonly holds: (light: PositionalLight) => boolean) {}

  /**
   * Takes the lights a render through `camera` shows, last in the scene first.
   * @perFrame
   */
  show(lights: readonly PositionalLight[], camera: THREE.Camera): void {
    cameraFrustum(camera, frustum);
    let count = 0;
    let rowCount = 0;
    // renderer_scene_cull.cpp:531
    for (let index = lights.length - 1; index >= 0; index--) {
      const light = lights[index]!;
      if (!this.holds(light)) continue;
      const box = lightBox(light, this.boxes[count] ?? growBoxes(this.boxes));
      const isShown = rowCount < MAX_RENDERABLE_LIGHTS && !isFadedOut(light) && frustum.intersectsBox(box);
      this.rowOf[count] = isShown ? rowCount : NO_ROW;
      this.sceneIndexOf[count] = index;
      this.ranked[count] = count;
      this.masks[count] = light.cullMask;
      this.energies[count] = light.lightEnergy ?? Math.abs(light.energy);
      this.ranges[count] = light.range;
      this.ranks[count] = light.pairingRank ?? count;
      count++;
      if (isShown) this.write(light, camera.matrixWorldInverse, rowCount++);
    }
    truncate(this.ranked, count);
    if (count > MAX_LIGHTS_PER_OBJECT) this.ranked.sort(this.byRank);
    this.words.commitChanges();
  }

  /**
   * Picks the lights of the object in `box` on `layers`, which `lightsBefore` lights precede in the scene.
   * @perFrame renderer_scene_cull.cpp:178-181, 2959-3036, rasterizer_scene_gles3.cpp:1331-1378
   */
  pairWith(box: THREE.Box3, layers: number, lightsBefore: number): void {
    const { kept, ranked, sceneIndexOf } = this;
    kept.clear();
    this.reaching = 0;
    for (let index = 0; index < ranked.length; index++)
      if (sceneIndexOf[ranked[index]!]! >= lightsBefore) this.offer(ranked[index]!, box, layers);
    for (let light = 0; light < ranked.length; light++)
      if (sceneIndexOf[light]! < lightsBefore) this.offer(light, box, layers);
    this.count = 0;
    for (let slot = 0; slot < kept.count; slot++) {
      const row = this.rowOf[kept.lights[slot]!]!;
      if (row !== NO_ROW) this.indices[this.count++] = row;
    }
  }

  private readonly byRank = (a: number, b: number): number => this.ranks[a]! - this.ranks[b]!;

  private offer(index: number, box: THREE.Box3, layers: number): void {
    const lit = this.boxes[index]!;
    if (this.reaching === MAX_RENDERABLE_LIGHTS || !(this.masks[index]! & layers) || !boxesOverlap(lit, box))
      return;
    this.reaching++;
    this.kept.offer(index, objectLightScore(box, lit, this.ranges[index]!, this.energies[index]!));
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
