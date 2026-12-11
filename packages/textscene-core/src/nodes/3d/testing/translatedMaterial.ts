import type * as THREE from 'three';
import { expect, vi } from 'vitest';
import { BoundNodeMaterial, type MaterialShader } from '../../../shaders/uniforms/boundMaterial';
import { SamplerBinding } from '../../../shaders/uniforms/samplerUniform';

/** The first load imports the translator, which takes seconds on a cold module cache. */
const TRANSLATOR_LOAD_TIMEOUT_MS = 20_000;

/** `mesh`, once its material is the translated one: until then a hidden surface stands in. */
export async function untilTranslated(mesh: THREE.Mesh): Promise<THREE.Mesh> {
  await vi.waitFor(() => expect(mesh.material).toBeInstanceOf(BoundNodeMaterial), {
    timeout: TRANSLATOR_LOAD_TIMEOUT_MS,
  });
  return mesh;
}

/** The texture the sampler `name` of a translated `material` reads now: a copy of its source. */
export function sampledTexture(material: THREE.Material, name: string): THREE.Texture | undefined {
  const { parameters } = (material as unknown as { shader: MaterialShader }).shader;
  const sampler = parameters.find(
    (parameter) => parameter instanceof SamplerBinding && parameter.declaration.name === name
  ) as SamplerBinding | undefined;
  return sampler?.boundTextures[0];
}

/** The textures every sampler of a translated `material` reads now, each a copy of its source. */
export function sampledTextures(material: THREE.Material): THREE.Texture[] {
  const { parameters } = (material as unknown as { shader: MaterialShader }).shader;
  return parameters.flatMap((parameter) =>
    parameter instanceof SamplerBinding ? [...parameter.boundTextures] : []
  );
}
