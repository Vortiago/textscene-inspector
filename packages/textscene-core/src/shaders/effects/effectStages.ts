import * as THREE from 'three';

/** One target an effect stage wrote, as its texels sit in memory: half floats as `Uint16Array` words. */
export interface EffectStage {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 4;
  readonly type: 'float' | 'half' | 'byte';
  readonly texels: Float32Array | Uint16Array | Uint8Array;
}

type Reader = (gl: THREE.WebGLRenderer, name: string, target: THREE.WebGLRenderTarget) => void;
let active: Reader | null = null;

/**
 * Only an explicit diagnostic request installs the synchronous readback.
 * @perFrame
 */
export function effectStageReader(): Reader | null {
  return active;
}

/** Starts a debug read of each effect target. The answer ends it with the last frame's stages. */
export function readEffectStages(): () => EffectStage[] {
  const stages = new Map<string, EffectStage>();
  const read: Reader = (gl, name, target) => {
    const { width, height, texture } = target;
    const type = typeOf(texture.type);
    const channels = texture.format === THREE.RedFormat ? 1 : 4;
    const key = `${name} ${width}x${height}`;
    let stage = stages.get(key);
    if (!stage || stage.channels !== channels || stage.type !== type) {
      const texels = texelsOf(type, width * height * channels);
      stage = { name, width, height, channels, type, texels };
      stages.set(key, stage);
    }
    readTarget(gl, target, stage);
  };
  active = read;
  return () => {
    if (active === read) active = null;
    return [...stages.values()];
  };
}

/** A single-channel row can end between words. Keep the binary file tightly packed at any size. */
function readTarget(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, stage: EffectStage): void {
  const { width, height, texels } = stage;
  if ((width * stage.channels * texels.BYTES_PER_ELEMENT) % 8 === 0)
    return gl.readRenderTargetPixels(target, 0, 0, width, height, texels);
  const { PACK_ALIGNMENT } = gl.getContext();
  const alignment = gl.state.getParameter(PACK_ALIGNMENT) as number;
  gl.state.pixelStorei(PACK_ALIGNMENT, 1);
  try {
    gl.readRenderTargetPixels(target, 0, 0, width, height, texels);
  } finally {
    gl.state.pixelStorei(PACK_ALIGNMENT, alignment);
  }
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
