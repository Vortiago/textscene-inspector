import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LightListBook } from './lightListBook';
import { PlacementRegistry } from './lightRegistry';
import { apartLightCapacity } from './normalMappedLighting';
import { DEFAULT_LIGHT_CULL_KEY } from './lightCullKey';
import { placementId, type CanvasLightDeclaration, type ItemPlacement } from './itemLightList';

const ITEM: ItemPlacement = { lightMask: 1, z: 0, layer: 0, takenLights: null };

const LIGHT: CanvasLightDeclaration = {
  reach: DEFAULT_LIGHT_CULL_KEY,
  sequence: 0,
  shadowItemCullMask: null,
  tintsShadow: false,
  mixes: false,
};

function lights(count: number): ReadonlyMap<number, CanvasLightDeclaration> {
  return new Map(Array.from({ length: count }, (_, ordinal) => [ordinal, { ...LIGHT, sequence: ordinal }]));
}

const newBook = () => new LightListBook(THREE.FloatType, () => new THREE.Vector3());

describe('LightListBook', () => {
  it('plans the lists of the declared placements', () => {
    const book = newBook();
    const placements = new PlacementRegistry();
    placements.declare(ITEM, 'plain');
    expect(book.plan(lights(2), placements)).toBe(true);
    expect(book.lists.has(placementId(ITEM))).toBe(true);
  });

  it('plans nothing when the lights and the placements stand', () => {
    const book = newBook();
    const placements = new PlacementRegistry();
    placements.declare(ITEM, 'plain');
    const declared = lights(2);
    book.plan(declared, placements);
    expect(book.plan(declared, placements)).toBe(false);
  });

  it('plans again when a placement comes', () => {
    const book = newBook();
    const placements = new PlacementRegistry();
    const declared = lights(2);
    book.plan(declared, placements);
    placements.declare(ITEM, 'plain');
    expect(book.plan(declared, placements)).toBe(true);
  });

  it('pads the places and modes of a list read apart to the capacity of its program (edge case)', () => {
    const book = newBook();
    const placements = new PlacementRegistry();
    placements.declare(ITEM, 'apart');
    book.plan(lights(3), placements);
    const apart = book.lists.get(placementId(ITEM))?.apart;
    expect(apart?.count).toBe(3);
    expect(apart?.places).toHaveLength(apartLightCapacity(3));
    expect(apart?.modes).toHaveLength(apartLightCapacity(3));
  });
});
