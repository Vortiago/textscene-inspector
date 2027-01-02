import * as THREE from 'three';
import { framebufferOf } from '../pipeline/frameBlit.js';
import { levelSize } from '../pipeline/mipLevels.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import {
  directionalShadowAtlasDepth,
  directionalShadowAtlasSide,
} from '../shadows/directional/shadowAtlas.js';
import { drawWithUncomparedDepth } from '../shadows/filter/uncomparedDepth.js';
import { positionalShadowAtlas } from '../shadows/positional/shadowAtlasTarget.js';
import { drawGodotDepth } from './godotDepth.js';
import { type EffectStageReader, installEffectStageReader } from './effectStageReader.js';

/** The stored texels, with half floats kept as Uint16Array words. */
export interface EffectStage {
  readonly name: string;
  readonly level: number;
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 4;
  readonly type: 'float' | 'half' | 'byte';
  readonly texels: Float32Array | Uint16Array | Uint8Array;
}

/** Full-size shadow maps can dwarf the screen buffers. Read them only on an explicit request. */
export type StageSelection = 'effects' | 'shadows';

export function readEffectStages(selection: StageSelection = 'effects'): () => EffectStage[] {
  const stages = new Map<string, EffectStage>();
  const read: EffectStageReader = (renderer, name, targets) => {
    if (selection !== 'effects') return;
    if ('texture' in targets) {
      const count = Math.max(1, targets.texture.mipmaps.length);
      for (let i = 0; i < count; i++) sample(renderer, name, targets, i, i);
    } else {
      targets.forEach((target, level) => sample(renderer, name, target, level, 0));
    }
  };
  if (selection === 'shadows')
    read.shadowMaps = (renderer, directional, positional) => {
      if (directional)
        shadow(renderer, 'directional shadow', directionalShadowAtlasDepth(), directionalShadowAtlasSide());
      if (positional) {
        const atlas = positionalShadowAtlas();
        shadow(renderer, 'positional shadow', atlas.depthTexture!, atlas.width);
      }
    };
  const stop = installEffectStageReader(read);

  // WebGL reads colour attachments. A float holds every D16 value after the move to Godot's reversed Z.
  function shadow(
    renderer: THREE.WebGLRenderer,
    name: string,
    depth: THREE.DepthTexture,
    side: number
  ): void {
    const copy = new THREE.WebGLRenderTarget(side, side, {
      type: THREE.FloatType,
      format: THREE.RedFormat,
      depthBuffer: false,
    });
    const { autoReset } = renderer.info;
    renderer.info.autoReset = false;
    try {
      drawOffscreen(renderer, () => {
        drawWithUncomparedDepth(renderer, [depth], () => drawGodotDepth(renderer, depth, copy));
        sample(renderer, name, copy, 0, 0);
      });
    } finally {
      renderer.info.autoReset = autoReset;
      copy.dispose();
    }
  }

  function sample(
    renderer: THREE.WebGLRenderer,
    name: string,
    target: THREE.WebGLRenderTarget,
    level: number,
    mip: number
  ): void {
    const width = levelSize(target.width, mip);
    const height = levelSize(target.height, mip);
    const { format, type } = target.texture;
    if (format !== THREE.RedFormat && format !== THREE.RGBAFormat)
      throw new Error(`Unsupported effect format ${format} for ${name}`);
    const channels = format === THREE.RedFormat ? 1 : 4;
    const data = typeOf(type);
    const key = `${name} ${level} ${width}x${height}`;
    let stage = stages.get(key);
    if (!stage || stage.channels !== channels || stage.type !== data) {
      const texels = texelsOf(data, width * height * channels);
      stage = { name, level, width, height, channels, type: data, texels };
      stages.set(key, stage);
    }
    readTarget(renderer, target, mip, stage);
  }

  return () => {
    stop();
    return [...stages.values()];
  };
}

// Three's readRenderTargetPixels cannot select a mip of a 2D render target (WebGLRenderer.js:3167).
function readTarget(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  mip: number,
  stage: EffectStage
): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { width, height, texels, channels, type } = stage;
  const source = framebufferOf(renderer, target, mip);
  if (!source) throw new Error(`Missing framebuffer for ${stage.name} level ${stage.level}`);
  // eslint-disable-next-line no-restricted-syntax -- three exposes only the draw binding to this probe.
  const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const alignment = renderer.state.getParameter(gl.PACK_ALIGNMENT) as number;
  const format = channels === 1 ? gl.RED : gl.RGBA;
  const scalar = type === 'byte' ? gl.UNSIGNED_BYTE : type === 'float' ? gl.FLOAT : gl.HALF_FLOAT;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
  try {
    renderer.state.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.readPixels(0, 0, width, height, format, scalar, texels);
    const error = gl.getError();
    if (error !== gl.NO_ERROR)
      throw new Error(`GL error ${error} reading ${stage.name} level ${stage.level}`);
  } finally {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
    renderer.state.pixelStorei(gl.PACK_ALIGNMENT, alignment);
  }
}

function typeOf(textureType: THREE.TextureDataType): EffectStage['type'] {
  if (textureType === THREE.FloatType) return 'float';
  if (textureType === THREE.HalfFloatType) return 'half';
  if (textureType === THREE.UnsignedByteType) return 'byte';
  throw new Error(`Unsupported effect texture type ${textureType}`);
}

function texelsOf(type: EffectStage['type'], count: number): EffectStage['texels'] {
  if (type === 'float') return new Float32Array(count);
  if (type === 'half') return new Uint16Array(count);
  return new Uint8Array(count);
}
