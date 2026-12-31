import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { passScene } from './passScene.mjs';

describe('passScene', () => {
  it.each([
    ['meshes', 'MeshInstance3D', 'materialOverride'],
    ['sprites', 'Sprite2D', 'materialPath'],
  ])('gives 100 %s distinct materials with one shader', (name, type, slot) => {
    const { nodes, internalResources } = new TscnParser().parse(passScene(name));
    const draws = nodes[0].children.filter((node) => node.type === type);
    expect(draws).toHaveLength(100);
    const materials = internalResources.filter((resource) => resource.type === 'ShaderMaterial');
    expect(materials).toHaveLength(100);
    const shader = internalResources.find((resource) => resource.type === 'Shader');
    const reference = (resource) => `SubResource("${resource.id}")`;
    expect(new Set(materials.map((material) => material.data.shader))).toEqual(new Set([reference(shader)]));
    const references = new Set(draws.map((node) => node.properties[slot]));
    expect(references.size).toBe(100);
    expect(references).toEqual(new Set(materials.map(reference)));
  });

  it('refuses an unknown control', () => {
    expect(() => passScene('lights')).toThrow(/lights/);
  });
});
