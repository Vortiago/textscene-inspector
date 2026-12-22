import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { NodeMaterial } from 'three/webgpu';
import { releaseShaderStages } from './shaderStageRelease';

type Read = { isShaderMaterial?: boolean };

/** A node material that a handler with the release has built a program for. */
function builtMaterial(): NodeMaterial {
  const handler = { build: vi.fn() };
  releaseShaderStages(handler);
  const material = new NodeMaterial();
  handler.build(material, new THREE.Mesh(), {});
  return material;
}

/** What three reads of `material` as it is disposed: whether it drops the shader stages. */
function readAtDispose(material: THREE.Material): (boolean | undefined)[] {
  const read: (boolean | undefined)[] = [];
  material.addEventListener('dispose', () => read.push((material as Read).isShaderMaterial));
  material.dispose();
  return read;
}

describe('releaseShaderStages', () => {
  it('has three drop the shader stages of a built material at its dispose, and only then', () => {
    const material = builtMaterial();
    expect((material as Read).isShaderMaterial).toBeFalsy();
    expect(readAtDispose(material)).toEqual([true]);
    expect((material as Read).isShaderMaterial).toBeFalsy();
  });

  it('leaves a shader material one after its dispose, so three uploads its uniforms again', () => {
    const material = new THREE.ShaderMaterial();
    const handler = { build: vi.fn() };
    releaseShaderStages(handler);
    handler.build(material, new THREE.Mesh(), {});
    material.dispose();
    expect(material.isShaderMaterial).toBe(true);
  });

  it('still builds the program', () => {
    const build = vi.fn();
    const handler = { build };
    const drawn = [new NodeMaterial(), new THREE.Mesh(), {}] as const;
    releaseShaderStages(handler);
    handler.build(...drawn);
    expect(build).toHaveBeenCalledWith(...drawn);
  });

  it('disposes a copy as itself, not as the material it was copied from', () => {
    const material = builtMaterial();
    const disposed = vi.fn();
    material.addEventListener('dispose', disposed);
    new NodeMaterial().copy(material).dispose();
    expect(disposed).not.toHaveBeenCalled();
  });

  it('leaves a material that a listener throws for as it was (error path)', () => {
    const material = builtMaterial();
    material.addEventListener('dispose', () => {
      throw new Error('a listener of the app');
    });
    expect(() => material.dispose()).toThrow('a listener of the app');
    expect((material as Read).isShaderMaterial).toBeFalsy();
  });
});
