import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { readRowsReversed } from '../language/readAsStored.js';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { TiledDispatch } from '../template/compute/tiledDispatch.js';
import { ownTemplateStage } from '../template/link.js';

/** A texture the chain reads: a chain target stores Godot's top row first, a drawn frame does not. */
export interface ChainSource {
  readonly texture: THREE.Texture;
  readonly isTopFirst: boolean;
}

const NONE_SUMMED: ReadonlySet<string> = new Set();

/**
 * @canonical A renderer's dispatch of an effect's compute template
 * The dispatch of the compute template at `path` under `defines`, built once per renderer. Its passes store
 * Godot's top-first rows, so each texture `reversed` names, a frame WebGL drew, reads its rows reversed.
 */
export function effectDispatch(
  path: string,
  defines: string,
  reversed: readonly string[] = [],
  summed: ReadonlySet<string> = NONE_SUMMED
): (gl: THREE.WebGLRenderer) => TiledDispatch {
  const modes = [...defines.matchAll(/#define (\w+)/g)].map(([, name]) => name).join(' ');
  const drawOf = (pass: Parameters<typeof emitComputePass>[0], index: number): ComputeDraw => {
    const draw = emitComputePass(pass, undefined, { summed });
    draw.mesh.name = path;
    draw.mesh.material.name = `${modes} pass ${index + 1}`.trimStart();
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
