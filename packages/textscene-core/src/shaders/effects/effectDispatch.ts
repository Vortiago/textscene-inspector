import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { readRowsReversed } from '../language/readAsStored.js';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { TiledDispatch } from '../template/compute/tiledDispatch.js';
import { ownTemplateStage } from '../template/link.js';

/** A texture a pass of the chain reads: a target of the chain stores Godot's top row first, a drawn frame does not. */
export interface ChainSource {
  readonly texture: THREE.Texture;
  readonly isTopFirst: boolean;
}

/**
 * @canonical A renderer's dispatch of an effect's compute template
 * The dispatch of the compute template at `path` under `defines`, built once per renderer. Its passes store
 * Godot's top-first rows, so each texture `reversed` names, a frame WebGL drew, reads its rows reversed.
 */
export function effectDispatch(
  path: string,
  defines: string,
  reversed: readonly string[] = []
): (gl: THREE.WebGLRenderer) => TiledDispatch {
  const drawOf = (pass: Parameters<typeof emitComputePass>[0]): ComputeDraw => {
    const draw = emitComputePass(pass);
    for (const name of reversed) {
      const texture = draw.textures.get(name);
      if (texture) readRowsReversed(texture);
    }
    return draw;
  };
  return perObject<THREE.WebGLRenderer, TiledDispatch>(
    () => new TiledDispatch(computePasses(ownTemplateStage(path, 'compute', defines)).map(drawOf))
  );
}
