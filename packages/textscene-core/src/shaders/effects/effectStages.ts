import * as THREE from 'three';
import { copyTexels } from '../pipeline/copyTexels.js';

/** One target an effect stage wrote, as its texels sit in memory: half floats as `Uint16Array` words. */
export interface EffectStage {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly type: 'float' | 'half' | 'byte';
  readonly texels: Float32Array | Uint16Array | Uint8Array;
}

/** Written by `readEffectStages` and `noteEffectStage`: each stage's last texels. Null while no read runs. */
let noted: Map<string, EffectStage> | null = null;

/** Starts a debug read of each effect target. The answer ends it with the last frame's stages. */
export function readEffectStages(): () => EffectStage[] {
  const stages = new Map<string, EffectStage>();
  noted = stages;
  return () => {
    if (noted === stages) noted = null;
    return [...stages.values()];
  };
}

/**
 * Reads `target` as stage `name` while a read runs, else returns at once.
 * @perFrame
 */
export function noteEffectStage(
  gl: THREE.WebGLRenderer,
  name: string,
  target: THREE.WebGLRenderTarget
): void {
  if (!noted) return;
  const { width, height } = target;
  const type = typeOf(target.texture.type);
  const texels = texelsOf(type, width * height * 4);
  readLevelZero(gl, target, texels);
  noted.set(`${name} ${width}x${height}`, { name, width, height, type, texels });
}

/** three reads no level of a target with its own mip chain, so its level 0 is read from a copy. */
function readLevelZero(
  gl: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  texels: EffectStage['texels']
): void {
  const { width, height } = target;
  if (target.texture.mipmaps.length === 0)
    return gl.readRenderTargetPixels(target, 0, 0, width, height, texels);
  const levelZero = new THREE.WebGLRenderTarget(width, height, {
    type: target.texture.type,
    depthBuffer: false,
  });
  copyTexels(gl, target.texture, levelZero);
  gl.readRenderTargetPixels(levelZero, 0, 0, width, height, texels);
  levelZero.dispose();
}

function typeOf(textureType: THREE.TextureDataType): EffectStage['type'] {
  if (textureType === THREE.FloatType) return 'float';
  if (textureType === THREE.HalfFloatType) return 'half';
  return 'byte';
}

function texelsOf(type: EffectStage['type'], count: number): EffectStage['texels'] {
  if (type === 'float') return new Float32Array(count);
  if (type === 'half') return new Uint16Array(count);
  return new Uint8Array(count);
}
