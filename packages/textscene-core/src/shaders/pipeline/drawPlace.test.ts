import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  drawPlaceOf,
  godotSurfaceIndexOf,
  setDrawPlace,
  setStandIn,
  standInHostOf,
  type DrawPlace,
} from './drawPlace';

const groupAt = (materialIndex: number): THREE.GeometryGroup => ({ start: 0, count: 3, materialIndex });

/** A draw at `place`. */
function placed(place: DrawPlace): THREE.Mesh {
  const draw = new THREE.Mesh();
  setDrawPlace(draw, place);
  return draw;
}

describe('drawPlaceOf', () => {
  it('reads the place a draw was given', () => {
    const link = new THREE.Mesh();
    const place = { pass: 2 };
    setDrawPlace(link, place);

    expect(drawPlaceOf(link)).toBe(place);
  });

  it('reads pass 0 for a draw no instance placed', () => {
    expect(drawPlaceOf(new THREE.Mesh()).pass).toBe(0);
  });

  it('reads the place set last', () => {
    const draw = new THREE.Mesh();
    setDrawPlace(draw, { pass: 1 });
    setDrawPlace(draw, { pass: 3 });

    expect(drawPlaceOf(draw).pass).toBe(3);
  });
});

describe('godotSurfaceIndexOf', () => {
  it("maps a draw group to Godot's index of its surface", () => {
    expect(godotSurfaceIndexOf(placed({ pass: 0, surfaceIndices: [4, 7] }), groupAt(1))).toBe(7);
  });

  it("keeps the group's own index where the place maps none", () => {
    expect(godotSurfaceIndexOf(placed({ pass: 0 }), groupAt(2))).toBe(2);
  });

  it('reads surface 0 for every group of a draw no instance placed, which keeps the push order', () => {
    expect(godotSurfaceIndexOf(new THREE.Mesh(), groupAt(3))).toBe(0);
  });

  it('maps a draw of the whole geometry as its first group', () => {
    expect(godotSurfaceIndexOf(placed({ pass: 0, surfaceIndices: [1] }), null)).toBe(1);
  });

  it("maps a stand-in to the surface of the host's group it draws, whatever group three passes", () => {
    const standIn = new THREE.Points();
    setStandIn(standIn, placed({ pass: 0, surfaceIndices: [4, 7] }), 1);

    expect(godotSurfaceIndexOf(standIn, null)).toBe(7);
  });
});

describe('setStandIn', () => {
  it("gives a stand-in its host's pass", () => {
    const standIn = new THREE.Points();
    setStandIn(standIn, placed({ pass: 2 }), 0);

    expect(drawPlaceOf(standIn).pass).toBe(2);
  });

  it('reads a place the host gets after the stand-in mounts', () => {
    const [host, standIn] = [new THREE.Mesh(), new THREE.Points()];
    setStandIn(standIn, host, 0);
    setDrawPlace(host, { pass: 3 });

    expect(drawPlaceOf(standIn).pass).toBe(3);
  });
});

describe('standInHostOf', () => {
  it('gives a stand-in the host it draws for', () => {
    const [host, standIn] = [new THREE.Mesh(), new THREE.Points()];
    setStandIn(standIn, host, 0);

    expect(standInHostOf(standIn)).toBe(host);
  });

  it('gives a host no host of its own', () => {
    const host = new THREE.Mesh();
    setStandIn(new THREE.Points(), host, 0);

    expect(standInHostOf(host)).toBeNull();
  });

  it('gives a draw nothing set a host for no host', () => {
    expect(standInHostOf(new THREE.Mesh())).toBeNull();
  });
});

describe('setDrawPlace', () => {
  it('places nothing for the null a released ref passes', () => {
    expect(() => setDrawPlace(null, { pass: 1 })).not.toThrow();
  });
});
