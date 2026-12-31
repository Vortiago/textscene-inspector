/** The one texel copy pass: a placement per draw, and the sRGB transfer a view copy needs. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  copyTexels,
  reversedTexelRows,
  viewportTransfer,
  WHOLE_TEXELS,
  type TexelPlacement,
  type TexelTransfer,
} from './texelCopy';

/** A renderer that keeps the uniforms and fragment of each pass it draws, read during the draw. */
function passRecorder() {
  const drawn: {
    pass: THREE.ShaderMaterial;
    fragment: string;
    source: unknown;
    placement: unknown;
    bounds: unknown;
    texelSize: unknown;
  }[] = [];
  const gl = {
    setRenderTarget: () => {},
    render: (quad: THREE.Mesh) => {
      const pass = quad.material as THREE.ShaderMaterial;
      drawn.push({
        pass,
        fragment: pass.fragmentShader,
        source: pass.uniforms.source!.value,
        placement: pass.uniforms.placement!.value,
        bounds: pass.uniforms.bounds?.value,
        texelSize: [...(pass.uniforms.texelSize!.value as number[])],
      });
    },
  };
  return { gl: gl as unknown as THREE.WebGLRenderer, drawn };
}

const sourceOf = (width: number, height: number) => new THREE.Texture({ width, height });

const copyWith = (transfer?: TexelTransfer, placement: TexelPlacement = WHOLE_TEXELS) => {
  const { gl, drawn } = passRecorder();
  const source = sourceOf(4, 2);
  copyTexels(gl, source, null, placement, transfer);
  return { drawn: drawn[0]!, source };
};

/** Texels 1 to 3 of the source's first row, placed one column to the left. */
const CROP: TexelPlacement = { offsetX: 1, offsetY: 0, rowStep: 1, bounds: [1, 0, 3, 1] };

describe('copyTexels', () => {
  it('draws the source through its placement', () => {
    const { drawn, source } = copyWith(undefined, CROP);
    expect(drawn).toMatchObject({ source, placement: [1, 0, 1], bounds: [1, 0, 3, 1] });
  });

  it("samples the texel under each pixel through the source's sampler, as Godot's blit does", () => {
    const { fragment } = copyWith().drawn;
    expect(fragment).toContain('textureLod( source, at * texelSize, 0.0 )');
    expect(fragment).not.toContain('texelFetch');
  });

  it('hands the pass the size of one source texel', () => {
    expect(copyWith().drawn.texelSize).toEqual([1 / 4, 1 / 2]);
  });

  it('tests no bounds for a placement that reads the whole source', () => {
    expect(copyWith().drawn.fragment).not.toContain('bounds');
  });

  it("reads transparent black outside a cropping placement's bounds", () => {
    expect(copyWith(undefined, CROP).drawn.fragment).toContain('inside ? textureLod(');
  });

  it('copies each texel unchanged with no transfer', () => {
    expect(copyWith().drawn.fragment).not.toContain('sRGBTransfer');
  });

  it('decodes each texel for a copy whose sRGB storage encodes it back', () => {
    expect(copyWith('decode').drawn.fragment).toContain('sRGBTransferEOTF');
  });

  it('clamps a half float below 0 before the decode, whose pow gives NaN for it', () => {
    expect(copyWith('decode').drawn.fragment).toContain('sRGBTransferEOTF( max( texel, 0.0 ) )');
  });

  it('encodes each texel for a copy that holds the bytes an sRGB storage decoded', () => {
    expect(copyWith('encode').drawn.fragment).toContain('sRGBTransferOETF');
  });

  it('clamps each texel to the range an 8-bit store holds before it encodes (a half float above 1)', () => {
    expect(copyWith('encode').drawn.fragment).toContain('sRGBTransferOETF( clamp( texel, 0.0, 1.0 ) )');
  });

  it('encodes each texel and writes alpha 1 for an opaque copy of linear texels', () => {
    expect(copyWith('encode-opaque').drawn.fragment).toContain(
      'vec4( sRGBTransferOETF( clamp( texel, 0.0, 1.0 ) ).rgb, 1.0 )'
    );
  });

  it('writes alpha 1 and keeps the colour for an opaque copy', () => {
    expect(copyWith('opaque').drawn.fragment).toContain('vec4( texel.rgb, 1.0 )');
  });

  it('decodes each texel and writes alpha 1 for an opaque copy into sRGB storage', () => {
    expect(copyWith('decode-opaque').drawn.fragment).toContain(
      'vec4( sRGBTransferEOTF( max( texel, 0.0 ) ).rgb, 1.0 )'
    );
  });

  it("reads the source's edge texel for a cropped texel past the source, as a clamped sampler does", () => {
    expect(copyWith(undefined, CROP).drawn.fragment).toContain(
      'clamp( at, vec2( 0.5 ), 1.0 / texelSize - 0.5 )'
    );
  });

  it('holds no texture once the draw ends', () => {
    expect(copyWith().drawn.pass.uniforms.source!.value).toBeNull();
  });
});

describe('reversedTexelRows', () => {
  it('reads each row from its mirror row, across the whole source', () => {
    expect(reversedTexelRows(3)).toEqual({ offsetX: 0, offsetY: 2, rowStep: -1, bounds: null });
  });
});

describe('viewportTransfer', () => {
  it('keeps the alpha a transparent viewport wrote', () => {
    expect([
      viewportTransfer('none', true),
      viewportTransfer('decode', true),
      viewportTransfer('encode', true),
    ]).toEqual(['none', 'decode', 'encode']);
  });

  it('writes alpha 1 for an opaque viewport, keeping the colour transfer', () => {
    expect([
      viewportTransfer('none', false),
      viewportTransfer('decode', false),
      viewportTransfer('encode', false),
    ]).toEqual(['opaque', 'decode-opaque', 'encode-opaque']);
  });
});
