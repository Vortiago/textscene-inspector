import { useLayoutEffect } from 'react';
import { render } from '@testing-library/react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { ClipMaskProvider } from '../canvasGroup/ClipMaskContext';
import { createClipMasking, type ClipMask } from '../canvasGroup/clipMask';
import { TemplateDrawClaimProvider, useTemplateDrawClaim } from '../components/LitCanvasItemPixels';
import { ShaderInForce } from './ShaderInForce';
import { CLIP_CHILDREN_SHADER } from '../../godot/rendering/defaultCanvasShader';

const shaderNamed = (file: string): ShaderText => ({ code: file, file, parameters: {}, textures: {} });
const OWN = shaderNamed('own');
const MATERIAL = shaderNamed('material');

/** What `ShaderInForce` draws with no mask: the file of the shader it hands its children, or `classic`. */
function drawn(shader: ShaderText | null, materialShader: ShaderText | null) {
  const { container } = render(
    <ShaderInForce shader={shader} materialShader={materialShader} hasMaterial={false} fallback="classic">
      {(inForce) => inForce.file}
    </ShaderInForce>
  );
  return container.textContent;
}

describe('ShaderInForce', () => {
  it.each([
    [OWN, MATERIAL, 'own'],
    [OWN, null, 'own'],
    [null, MATERIAL, 'material'],
    [null, null, 'classic'],
  ] as const)('with own %o and material %o draws %s', (shader, materialShader, expected) => {
    expect(drawn(shader, materialShader)).toBe(expected);
  });
});

const BUFFER = new THREE.Texture();

/** The shader a draw refuses, which then draws nothing and claims no pixels. */
const REFUSED = shaderNamed('refused');

/** A draw that claims the item's pixels, as a compiled slot does, unless its shader is refused. */
function ClaimingDraw({ name, isRefused }: { name: string; isRefused: boolean }) {
  const claim = useTemplateDrawClaim();
  useLayoutEffect(() => (isRefused ? undefined : claim?.()), [claim, isRefused]);
  return isRefused ? null : <mesh name={name} />;
}

/** A mesh named for the shader it draws, and `+screen` where it reads the mask's buffer. */
function drawOf(shader: ShaderText, screenTexture?: THREE.Texture) {
  const name = shader.code === CLIP_CHILDREN_SHADER ? 'clip' : shader.file;
  return (
    <ClaimingDraw name={screenTexture === BUFFER ? `${name}+screen` : name} isRefused={shader === REFUSED} />
  );
}

/** The names of the meshes an owner under `mask` draws, each with whether it shows. */
async function maskedDraws(
  mask: ClipMask,
  {
    shader = OWN as ShaderText | null,
    materialShader = MATERIAL as ShaderText | null,
    hasMaterial = false,
  } = {}
) {
  const renderer = await ReactThreeTestRenderer.create(
    <ClipMaskProvider value={mask}>
      <ShaderInForce
        shader={shader}
        materialShader={materialShader}
        hasMaterial={hasMaterial}
        fallback={<mesh name="classic" />}
      >
        {drawOf}
      </ShaderInForce>
    </ClipMaskProvider>
  );
  const scene = renderer.scene.instance;
  return () => {
    const shown: Record<string, boolean> = {};
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      let isShown = true;
      for (let o: THREE.Object3D | null = object; o; o = o.parent) isShown &&= o.visible;
      shown[object.name] = isShown;
    });
    return shown;
  };
}

describe('ShaderInForce under a clip_children mask', () => {
  it("draws the owner's own pixels until the pass masks, and then the clip children shader over the buffer", async () => {
    const mask = createClipMasking().maskOf('clipAndDraw', BUFFER);
    const shown = await maskedDraws(mask);
    const unmasked = shown();

    mask.startMasking();

    expect([unmasked, shown()]).toEqual([
      { own: true, 'clip+screen': false },
      { own: false, 'clip+screen': true },
    ]);
  });

  it('draws the own pixels again once the pass stops masking', async () => {
    const mask = createClipMasking().maskOf('clipAndDraw', BUFFER);
    const shown = await maskedDraws(mask);
    mask.startMasking();

    mask.stopMasking();

    expect(shown()).toEqual({ own: true, 'clip+screen': false });
  });

  it("masks a CLIP_ONLY owner that has a material with that material's shader over the buffer", async () => {
    const mask = createClipMasking().maskOf('clipOnly', BUFFER);
    const shown = await maskedDraws(mask, { shader: null, hasMaterial: true });

    mask.startMasking();

    expect(shown()).toEqual({ material: false, 'material+screen': true });
  });

  it('masks a CLIP_ONLY owner with no material through the clip children shader', async () => {
    const mask = createClipMasking().maskOf('clipOnly', BUFFER);
    const shown = await maskedDraws(mask, { shader: null });

    mask.startMasking();

    expect(shown()).toEqual({ material: false, 'clip+screen': true });
  });

  it('masks a CLIP_AND_DRAW owner through the clip children shader over its own shader', async () => {
    const mask = createClipMasking().maskOf('clipAndDraw', BUFFER);
    const shown = await maskedDraws(mask, { hasMaterial: true });

    mask.startMasking();

    expect(shown()).toEqual({ own: false, 'clip+screen': true });
  });

  it('leaves the claim of the pixels to the own side, so its classic fallback keeps its lights', async () => {
    const claim = vi.fn(() => () => {});
    await ReactThreeTestRenderer.create(
      <TemplateDrawClaimProvider value={claim}>
        <ClipMaskProvider value={createClipMasking().maskOf('clipAndDraw', BUFFER)}>
          <ShaderInForce shader={REFUSED} materialShader={null} hasMaterial={false} fallback={null}>
            {drawOf}
          </ShaderInForce>
        </ClipMaskProvider>
      </TemplateDrawClaimProvider>
    );

    expect(claim).not.toHaveBeenCalled();
  });

  it('leaves an owner with no shader in force to its classic pixels, which take the mask themselves', async () => {
    const shown = await maskedDraws(createClipMasking().maskOf('clipOnly', BUFFER), {
      shader: null,
      materialShader: null,
    });

    expect(shown()).toEqual({ classic: true });
  });
});
