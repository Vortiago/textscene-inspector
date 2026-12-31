import type * as THREE from 'three';
import { drawFullScreen, fullScreenPass } from './fullScreenPass';
import { perObject } from '@textscene/utils/perObject';

/** A target pixel reads its column plus `offsetX` and its row times `rowStep` plus `offsetY`, in texels. */
export interface TexelPlacement {
  offsetX: number;
  offsetY: number;
  /** 1 keeps the rows in order, -1 reverses them. */
  rowStep: 1 | -1;
  /** `[left, bottom, right, top)`: zero outside, the edge texel past the source. Null: a same-size target. */
  bounds: readonly [number, number, number, number] | null;
}

/** Every texel of the source, in place, into a target of its size. */
export const WHOLE_TEXELS: TexelPlacement = { offsetX: 0, offsetY: 0, rowStep: 1, bounds: null };

/** Every texel of a source `height` texels high, each row from its mirror row, into a target of its size. */
export function reversedTexelRows(height: number): TexelPlacement {
  return { offsetX: 0, offsetY: height - 1, rowStep: -1, bounds: null };
}

/**
 * What a copy does to each texel. `decode` fills an SRGB8_ALPHA8 storage from bytes, which it
 * encodes back to the same byte. `encode` fills an RGBA8 storage from linear texels, those of an
 * SRGB8_ALPHA8 storage or a half float, and clamps them to what 8 bits hold, as the screen blit
 * does (`blit.glsl:136`). `none` copies the texel as it is. The `-opaque` transfers write alpha 1,
 * as Godot samples a viewport without `transparent_bg` with `swizzle_a = ONE`
 * (`texture_storage.cpp:3641-3642`): a SUB or MUL item that lowers the alpha never shows through.
 */
export type TexelTransfer = 'none' | 'decode' | 'encode' | 'opaque' | 'decode-opaque' | 'encode-opaque';

const OPAQUE_TRANSFER: Record<'none' | 'decode' | 'encode', TexelTransfer> = {
  none: 'opaque',
  decode: 'decode-opaque',
  encode: 'encode-opaque',
};

/**
 * The transfer a viewport's frame copy takes: `colour`, with alpha 1 unless `isTransparent`.
 * @perFrame
 */
export function viewportTransfer(
  colour: 'none' | 'decode' | 'encode',
  isTransparent: boolean
): TexelTransfer {
  return isTransparent ? colour : OPAQUE_TRANSFER[colour];
}

const TRANSFERS: Record<TexelTransfer, string> = {
  none: 'texel',
  // A half float below 0 is NaN in the EOTF's pow.
  decode: 'vec4( sRGBTransferEOTF( max( texel, 0.0 ) ).rgb, texel.a )',
  encode: 'vec4( sRGBTransferOETF( clamp( texel, 0.0, 1.0 ) ).rgb, texel.a )',
  opaque: 'vec4( texel.rgb, 1.0 )',
  'decode-opaque': 'vec4( sRGBTransferEOTF( max( texel, 0.0 ) ).rgb, 1.0 )',
  'encode-opaque': 'vec4( sRGBTransferOETF( clamp( texel, 0.0, 1.0 ) ).rgb, 1.0 )',
};

/** How a pass reads the source texel for its pixel: the whole source, or a crop that tests its bounds. */
interface CopyKind {
  readonly label: string;
  readonly declarations: string;
  readonly sample: string;
  readonly uniforms: () => Record<string, THREE.IUniform>;
}

/** Samples each texel at its centre, as `blit.glsl:150` does. */
const WHOLE_COPY: CopyKind = {
  label: '',
  declarations: '',
  sample: 'vec4 texel = textureLod( source, at * texelSize, 0.0 );',
  uniforms: () => ({}),
};

const CROP_COPY: CopyKind = {
  label: ':crop',
  declarations: 'uniform vec4 bounds;',
  sample: /* glsl */ `bool inside = all( greaterThanEqual( at, bounds.xy ) ) && all( lessThan( at, bounds.zw ) );
  vec4 texel = inside ? textureLod( source, clamp( at, vec2( 0.5 ), 1.0 / texelSize - 0.5 ) * texelSize, 0.0 ) : vec4( 0.0 );`,
  uniforms: () => ({ bounds: { value: [0, 0, 0, 0] } }),
};

const copyFragment = (transfer: TexelTransfer, kind: CopyKind) => /* glsl */ `
uniform sampler2D source;
uniform vec3 placement;
uniform vec2 texelSize;
${kind.declarations}
void main() {
  vec2 at = vec2( gl_FragCoord.x + placement.x, ( gl_FragCoord.y - 0.5 ) * placement.z + placement.y + 0.5 );
  ${kind.sample}
  gl_FragColor = ${TRANSFERS[transfer]};
}`;

type CopyPasses = Record<TexelTransfer, THREE.ShaderMaterial>;

const copyPassesOf = (kind: CopyKind): CopyPasses =>
  Object.fromEntries(
    (Object.keys(TRANSFERS) as TexelTransfer[]).map((transfer) => [transfer, copyPass(transfer, kind)])
  ) as CopyPasses;

/** One pass a renderer, transfer and kind: three's dispose listener on a material holds the renderer. */
const copyPassesFor = perObject<THREE.WebGLRenderer, { whole: CopyPasses; cropping: CopyPasses }>(() => ({
  whole: copyPassesOf(WHOLE_COPY),
  cropping: copyPassesOf(CROP_COPY),
}));

function copyPass(transfer: TexelTransfer, kind: CopyKind): THREE.ShaderMaterial {
  return fullScreenPass(`TexelCopy:${transfer}${kind.label}`, copyFragment(transfer, kind), {
    source: { value: null },
    placement: { value: [0, 0, 1] },
    texelSize: { value: [1, 1] },
    ...kind.uniforms(),
  });
}

/**
 * Draws `source`'s texels into `target`, or into the drawing buffer for null, placed by `placement`
 * and converted by `transfer`. The pass holds no texture once the draw ends.
 *
 * @canonical Copy a texture's texels into a render target
 * @perFrame
 */
export function copyTexels(
  gl: THREE.WebGLRenderer,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget | null,
  placement: TexelPlacement,
  transfer: TexelTransfer = 'none'
): void {
  const passes = copyPassesFor(gl);
  const pass = (placement.bounds ? passes.cropping : passes.whole)[transfer];
  const { uniforms } = pass;
  uniforms.source!.value = source;
  // Written in place: a copy runs every frame, and a new array each draw is garbage each frame.
  const at = uniforms.placement!.value as number[];
  at[0] = placement.offsetX;
  at[1] = placement.offsetY;
  at[2] = placement.rowStep;
  // Every source is a render target's texture, whose image is its size.
  const { width, height } = source.image as { width: number; height: number };
  const texelSize = uniforms.texelSize!.value as number[];
  texelSize[0] = 1 / width;
  texelSize[1] = 1 / height;
  if (placement.bounds) uniforms.bounds!.value = placement.bounds;
  try {
    drawFullScreen(gl, pass, target);
  } finally {
    uniforms.source!.value = null;
  }
}
