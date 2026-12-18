import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  cloneImportedMaterial,
  importTemplateOf,
  importedProperties,
  tagImportedMaterial,
} from './importedMaterials';

function importedMaterial(): THREE.Material {
  const material = new THREE.MeshStandardMaterial();
  tagImportedMaterial(material, { properties: { albedo_color: 'Color(1, 0, 0, 1)' }, textures: {} });
  return material;
}

describe('cloneImportedMaterial', () => {
  it('gives a copy whose template is the glTF material', () => {
    const material = importedMaterial();

    const clone = cloneImportedMaterial(material);

    expect(clone).not.toBe(material);
    expect(importTemplateOf(clone)).toBe(material);
  });

  it('keeps the import on the copy', () => {
    const clone = cloneImportedMaterial(importedMaterial());

    expect(importedProperties(clone)).toEqual({ albedo_color: 'Color(1, 0, 0, 1)' });
  });

  it('points a copy of a copy at the glTF material', () => {
    const material = importedMaterial();

    const clone = cloneImportedMaterial(cloneImportedMaterial(material));

    expect(importTemplateOf(clone)).toBe(material);
  });
});

describe('importTemplateOf', () => {
  it('answers a material no instance cloned with itself', () => {
    const material = importedMaterial();

    expect(importTemplateOf(material)).toBe(material);
  });
});
