import type * as THREE from 'three';
import type { FogVolumeDispatch } from '../../shaders/fog/fogDensityMaps.js';
import type { TranspiledFog } from '../../shaders/fog/transpileFog.js';
import {
  emptyFogVolumeDispatch,
  writeFogVolumeDispatch,
  type FogVolumeView,
} from '../../shaders/fog/volumetric/fogVolumeDispatch.js';
import { visibleInTree } from '../visibleInTree.js';
import { cameraCullMask, isInMask } from '../visualLayers.js';
import type { FogVolumeObject } from './fogVolumeObject.js';
import { RowBuffer } from '../rowTexture/packedRows.js';
import { truncate } from '@textscene/utils/truncate';

/** One volume's dispatch, and the fog shader it runs with the values its parameters took. */
export interface FogVolumeDraw {
  fog: TranspiledFog;
  values: object | null;
  readonly dispatch: FogVolumeDispatch;
}

/** A dispatch's numbers, which a redraw compares: position, size, corner, shape, kernel and transform. */
const ROW_LENGTH = 3 + 3 + 3 + 1 + 3 + 16;

/** Scratch for one volume's row, overwritten by each. */
const row = new Float32Array(ROW_LENGTH);

/** The draws of every visible volume with a fog shader, rewritten in place by each `pack`. */
export class FogVolumeDraws extends RowBuffer {
  readonly draws: FogVolumeDraw[] = [];
  /** A draw for each slot a pack has filled, which later packs overwrite in place. */
  private readonly slots: FogVolumeDraw[] = [];
  /** Whether a draw's shader reads `TIME`, which redraws the fog each frame. */
  usesTime = false;

  constructor() {
    super(ROW_LENGTH);
  }

  /** Finds the draws of `volumes` as `camera` sees them in `view`, and answers whether any changed. */
  pack(volumes: readonly FogVolumeObject[], camera: THREE.Camera, view: FogVolumeView): boolean {
    this.begin();
    let hasFogChanged = false;
    let count = 0;
    this.usesTime = false;
    const cullMask = cameraCullMask(camera);
    for (const volume of volumes) {
      if (!volume.fog || !isInMask(volume, cullMask) || !visibleInTree(volume)) continue;
      const draw = this.slotAt(count, volume.fog);
      if (!writeFogVolumeDispatch(volume, camera, view, draw.dispatch)) continue;
      if (this.draws[count] !== draw || draw.fog !== volume.fog || draw.values !== volume.fogValues)
        hasFogChanged = true;
      draw.fog = volume.fog;
      draw.values = volume.fogValues;
      this.draws[count++] = draw;
      this.usesTime ||= volume.fog.usesTime;
      this.append(rowOf(draw.dispatch));
    }
    truncate(this.draws, count);
    return this.finish() || hasFogChanged;
  }

  private slotAt(index: number, fog: TranspiledFog): FogVolumeDraw {
    this.slots[index] ??= { fog, values: null, dispatch: emptyFogVolumeDispatch() };
    return this.slots[index];
  }
}

function rowOf({ push, kernel }: FogVolumeDispatch): Float32Array {
  push.position.toArray(row, 0);
  push.size.toArray(row, 3);
  push.corner.toArray(row, 6);
  row[9] = push.shape;
  kernel.toArray(row, 10);
  row.set(push.transform.elements, 13);
  return row;
}
