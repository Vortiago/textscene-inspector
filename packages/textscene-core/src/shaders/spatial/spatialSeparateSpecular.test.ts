import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { drawsSeparateSpecular, separateSpecularDrawOf } from '../pipeline/separateSpecularDraws.js';
import type { BoundNodeMaterial } from '../uniforms/boundMaterial.js';
import { transpileSpatial, type SpatialOptions } from './transpileSpatial.js';

const SCATTERS = 'shader_type spatial;\nvoid fragment() { SSS_STRENGTH = 0.5; }';

/** Disposed after each test, so no test sees another's live material. */
const made: THREE.Material[] = [];

afterEach(() => made.splice(0).forEach((material) => material.dispose()));

function materialOf(source: string, options?: SpatialOptions): THREE.Material {
  const { material } = transpileSpatial(source, options);
  made.push(material);
  return material;
}

describe('the separate-specular draw of a translated surface', () => {
  it('draws a surface that writes SSS_STRENGTH over the frame depth, unblended', () => {
    const draw = separateSpecularDrawOf(materialOf(SCATTERS));

    expect(draw?.material).toMatchObject({
      depthFunc: THREE.LessEqualDepth,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NoBlending,
    });
  });

  it('builds its material once', () => {
    const draw = separateSpecularDrawOf(materialOf(SCATTERS))!;

    expect(draw.material).toBe(draw.material);
  });

  it("fits a program past the device's texture units through the surface's fit of the moment", () => {
    const material = materialOf(SCATTERS) as BoundNodeMaterial;
    const separateSpecular = separateSpecularDrawOf(material)!.material as BoundNodeMaterial;
    const fit = vi.fn(() => true);
    material.onOverTextureUnits = fit;
    const rebuild = () => 16;

    separateSpecular.onOverTextureUnits?.(18, 16, rebuild);

    expect(fit).toHaveBeenCalledWith(18, 16, rebuild);
  });

  it.each([true, false])("answers %s where the surface's fit answers it", (fits) => {
    const material = materialOf(SCATTERS) as BoundNodeMaterial;
    const separateSpecular = separateSpecularDrawOf(material)!.material as BoundNodeMaterial;
    material.onOverTextureUnits = () => fits;

    expect(separateSpecular.onOverTextureUnits?.(18, 16, () => 16)).toBe(fits);
  });

  it('answers that a program of a surface with no fit does not fit (edge case)', () => {
    const material = materialOf(SCATTERS) as BoundNodeMaterial;
    const separateSpecular = separateSpecularDrawOf(material)!.material as BoundNodeMaterial;
    material.onOverTextureUnits = null;

    expect(separateSpecular.onOverTextureUnits?.(18, 16, () => 16)).toBe(false);
  });

  it('leaves out a surface that does not name SSS_STRENGTH', () => {
    expect(separateSpecularDrawOf(materialOf('shader_type spatial;\nvoid fragment() {}'))).toBeNull();
  });

  it('leaves out an alpha surface, which the alpha pass draws after the scattering (edge case)', () => {
    const source = 'shader_type spatial;\nvoid fragment() { SSS_STRENGTH = 0.5; ALPHA = 0.5; }';

    expect(separateSpecularDrawOf(materialOf(source))).toBeNull();
  });

  it('leaves out a gl_compatibility surface, which has no scattering pass (edge case)', () => {
    expect(separateSpecularDrawOf(materialOf(SCATTERS, { renderingMethod: 'gl_compatibility' }))).toBeNull();
  });
});

describe('whether a translated surface draws a separate specular', () => {
  it('holds while a scattering material lives', () => {
    materialOf(SCATTERS);

    expect(drawsSeparateSpecular()).toBe(true);
  });

  it('ends when the last scattering material is disposed', () => {
    materialOf(SCATTERS).dispose();

    expect(drawsSeparateSpecular()).toBe(false);
  });
});
