import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { sameMatrixElements } from '../../pipeline/matrixResult.js';
import type { TemplateBlock } from '../../template/templateBlock.js';
import { BlockWords } from '../../uniforms/uniformBlock.js';
import type { PositionalLight } from '../positionalLights.js';

// Light boxes, positions and directions read the three rows of a Transform3D, including the signs of zero.
function sameLightTransform(a: THREE.Matrix4['elements'], b: Float64Array): boolean {
  for (let i = 0; i < 16; i += 4)
    if (!Object.is(a[i], b[i]) || !Object.is(a[i + 1], b[i + 1]) || !Object.is(a[i + 2], b[i + 2]))
      return false;
  return true;
}

/** The inputs of lightBox, writeLightRow and the sort in RenderedLights.show. */
class LightInputs {
  private readonly pose = new Float64Array(16);
  private readonly colour = { r: 0, g: 0, b: 0 };
  private spot = false;
  private width?: number;
  private height?: number;
  private energy = 0;
  private lightEnergy?: number;
  private rank?: number;
  private range = 0;
  private attenuation = 0;
  private angle = 0;
  private cone = 0;
  private size = 0;
  private specular = 0;
  private mask = 0;
  private bake = 0;

  /** A caller may edit the same light, matrix and colour between two writes. @perFrame */
  changed(light: PositionalLight): boolean {
    const { transform, color, area } = light;
    if (
      this.spot === light.isSpot &&
      Object.is(this.energy, light.energy) &&
      this.lightEnergy === light.lightEnergy &&
      this.rank === light.pairingRank &&
      this.mask === light.cullMask &&
      this.range === light.range &&
      Object.is(this.attenuation, light.attenuation) &&
      this.angle === light.spotAngle &&
      Object.is(this.cone, light.spotAttenuation) &&
      Object.is(this.size, light.size) &&
      Object.is(this.specular, light.specular) &&
      this.bake === light.bakeMode &&
      this.width === area?.size.x &&
      this.height === area?.size.y &&
      Object.is(this.colour.r, color.r) &&
      Object.is(this.colour.g, color.g) &&
      Object.is(this.colour.b, color.b) &&
      sameLightTransform(transform.elements, this.pose)
    )
      return false;
    this.spot = light.isSpot;
    this.energy = light.energy;
    this.lightEnergy = light.lightEnergy;
    this.rank = light.pairingRank;
    this.mask = light.cullMask;
    this.range = light.range;
    this.attenuation = light.attenuation;
    this.angle = light.spotAngle;
    this.cone = light.spotAttenuation;
    this.size = light.size;
    this.specular = light.specular;
    this.bake = light.bakeMode;
    this.width = area?.size.x;
    this.height = area?.size.y;
    this.colour.r = color.r;
    this.colour.g = color.g;
    this.colour.b = color.b;
    this.pose.set(transform.elements);
    return true;
  }
}

/** Without a shared scene, a write needs to check the view and each light before it can reuse the rows. */
export class ViewInputs {
  private readonly view = new Float64Array(16);
  private readonly projection = new Float64Array(16);
  private coordinates?: THREE.CoordinateSystem;
  private reversed = false;
  private readonly held: LightInputs[] = [];
  private count = -1;

  /** @perFrame */
  changed(lights: readonly PositionalLight[], camera: THREE.Camera): boolean {
    let changed = this.count !== lights.length;
    if (!changed && !lights.length) return false;
    for (let i = 0; i < lights.length; i++) {
      const held = (this.held[i] ??= new LightInputs());
      if (held.changed(lights[i]!)) changed = true;
    }
    if (
      !changed &&
      this.coordinates === camera.coordinateSystem &&
      this.reversed === camera.reversedDepth &&
      sameMatrixElements(camera.matrixWorldInverse.elements, this.view) &&
      sameMatrixElements(camera.projectionMatrix.elements, this.projection)
    )
      return false;
    this.count = lights.length;
    this.coordinates = camera.coordinateSystem;
    this.reversed = camera.reversedDepth;
    this.view.set(camera.matrixWorldInverse.elements);
    this.projection.set(camera.projectionMatrix.elements);
    return true;
  }
}

// A host reader can edit a row or shorten the upload. Keep the source intact for the next draw.
class BoundLightRows {
  private readonly words: BlockWords;
  private readonly read = () => this.words;
  private source?: BlockWords;
  private sourceVersion = 0;
  private boundVersion = 0;

  constructor(slots: number) {
    this.words = new BlockWords(slots);
  }

  /** @perFrame */
  supply(block: TemplateBlock, source: BlockWords): void {
    if (this.words.version !== this.boundVersion) {
      this.words.write(source.words);
    } else if (this.source !== source || this.sourceVersion !== source.version) {
      // Two cameras can supply identical rows. A new block contains only zeroes until its first edit.
      if (this.sourceVersion || source.version) {
        const { changes, words } = source;
        const partial = this.source === source && this.sourceVersion === changes.fromVersion;
        const end = partial ? changes.end : words.length;
        for (let i = partial ? changes.first : 0; i < end; i++) this.words.setWord(i, words[i]!);
        this.words.commitChanges();
      }
    }
    this.source = source;
    this.sourceVersion = source.version;
    this.boundVersion = this.words.version;
    block.readEachDraw(this.read);
  }
}

export const lightRowsOf = perObject((owner: { readonly slots: number }) => new BoundLightRows(owner.slots));
