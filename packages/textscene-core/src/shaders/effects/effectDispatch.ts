import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { TiledDispatch } from '../template/compute/tiledDispatch.js';
import { ownTemplateStage } from '../template/link.js';

const NONE_SUMMED: ReadonlySet<string> = new Set();

/**
 * @canonical A renderer's dispatch of an effect's compute template
 * The dispatch of the compute template at `path` under `defines`, built once per renderer. Its passes
 * read and store Godot's top-first rows, as the world draws them.
 */
export function effectDispatch(
  path: string,
  defines: string,
  summed: ReadonlySet<string> = NONE_SUMMED
): (gl: THREE.WebGLRenderer) => TiledDispatch {
  const modes = [...defines.matchAll(/#define (\w+)/g)].map(([, name]) => name).join(' ');
  const drawOf = (pass: Parameters<typeof emitComputePass>[0], index: number): ComputeDraw => {
    const draw = emitComputePass(pass, undefined, { summed });
    draw.mesh.name = path;
    draw.mesh.material.name = `${modes} pass ${index + 1}`.trimStart();
    return draw;
  };
  return perObject<THREE.WebGLRenderer, TiledDispatch>(
    () => new TiledDispatch(computePasses(ownTemplateStage(path, 'compute', defines)).map(drawOf))
  );
}
