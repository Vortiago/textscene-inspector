import * as THREE from 'three';
import { isSamplerType, shapeOf } from '../../../shaders/language/types';
import { blockLayout } from '../../../shaders/template/blockLayout';
import { BoundNodeMaterial, type MaterialShader } from '../../../shaders/uniforms/boundMaterial';
import { wordsOf } from '../../../shaders/uniforms/uniformNodes.testkit';

/** The float lanes of the uniform `name` in the block of `material`. Throws for an undeclared value. */
export function uniformLanes(material: THREE.Material, name: string): number[] {
  const { parameters } = (material as unknown as { shader: MaterialShader }).shader;
  const valued = parameters.filter(
    ({ declaration }) => declaration.scope !== 'instance' && !isSamplerType(declaration.type)
  );
  const { members } = blockLayout(
    valued.map(({ declaration }) =>
      declaration.scope === 'global' ? { ...declaration, type: 'uint' } : declaration
    ),
    'std140',
    () => undefined
  );
  const index = valued.findIndex(({ declaration }) => declaration.name === name);
  if (index < 0) throw new Error(`expected a uniform ${name} with a value, got ${material.type}`);
  const words = wordsOf((valued[index] as unknown as { value: never }).value);
  const lanes = new Float32Array(words.buffer, words.byteOffset, words.length);
  const { offset, type } = members[index]!;
  return Array.from(lanes.subarray(offset / 4, offset / 4 + shapeOf(type)!.lanes));
}

/** The first lane of the uniform `name`: the whole value of a float uniform. */
export const uniformScalar = (material: THREE.Material, name: string): number =>
  uniformLanes(material, name)[0]!;

/** The linear red, green and blue of the colour uniform `albedo`. */
export function albedoRgb(material: THREE.Material): [number, number, number] {
  const [r, g, b] = uniformLanes(material, 'albedo');
  return [r!, g!, b!];
}

/** The `albedo` uniform as the six hex digits of its sRGB colour. */
export function albedoHex(material: THREE.Material): string {
  const [r, g, b] = albedoRgb(material);
  return new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace).getHexString();
}

/** The Godot shader text `material` draws. Throws for a material the translator did not make. */
export function shaderTextOf(material: THREE.Material): string {
  if (!(material instanceof BoundNodeMaterial))
    throw new Error(`expected a translated material, got ${material.type}`);
  return material.source.text;
}

/** The textures the sampler uniform `name` of `material` reads now. */
export function samplerTextures(material: THREE.Material, name: string): THREE.Texture[] {
  const { parameters } = (material as unknown as { shader: MaterialShader }).shader;
  const sampler = parameters.find(({ declaration }) => declaration.name === name);
  if (!sampler) throw new Error(`expected a sampler ${name}, got ${material.type}`);
  return (sampler as unknown as { boundTextures: THREE.Texture[] }).boundTextures;
}

/** Whether `material` draws Godot's default material: mid-grey, rough and slightly metallic. */
export function drawsGodotDefaultMaterial(material: THREE.Material): boolean {
  const text = shaderTextOf(material);
  return ['ALBEDO = vec3(0.6);', 'ROUGHNESS = 0.8;', 'METALLIC = 0.2;'].every((line) => text.includes(line));
}

/** The pixels of each point draw: 1 for a native draw, else the `point_size` of each shown quad. */
export function pointSizesOf(points: THREE.Points): number[] {
  const own = points.material instanceof BoundNodeMaterial && points.material.visible ? [1] : [];
  const drawn = points.children.flatMap((child) => {
    if ((child as THREE.Points).isPoints) return pointSizesOf(child as THREE.Points);
    if (!child.visible) return [];
    return [uniformScalar((child as THREE.Mesh).material as THREE.Material, 'point_size')];
  });
  return [...own, ...drawn];
}
