import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { useClipMask } from '../canvasGroup/ClipMaskContext';
import type { ClipMask } from '../canvasGroup/clipMask';
import { ShaderInForce } from './ShaderInForce';

vi.mock('../canvasGroup/ClipMaskContext', () => ({ useClipMask: vi.fn() }));

const shaderNamed = (file: string): ShaderText => ({ code: '', file, parameters: {}, textures: {} });
const OWN = shaderNamed('own');
const MATERIAL = shaderNamed('material');

const MASK = {} as ClipMask;

/** What `ShaderInForce` draws: the file of the shader it hands its children, or `classic`. */
function drawn(shader: ShaderText | null, materialShader: ShaderText | null, isClipMask = false) {
  vi.mocked(useClipMask).mockReturnValue(isClipMask ? MASK : null);
  const { container } = render(
    <ShaderInForce shader={shader} materialShader={materialShader} fallback="classic">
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

  it.each([
    [OWN, 'own'],
    [null, 'classic'],
  ] as const)("draws a clip_children owner's own pixels with own %o through %s", (shader, expected) => {
    expect(drawn(shader, MATERIAL, true)).toBe(expected);
  });
});
