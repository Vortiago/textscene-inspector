import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MaterialAttach } from '../materials/swappedMaterials';
import {
  godotSurfaceAttach,
  mountAttach,
  type GodotSurfaceHost,
  type SurfaceModule,
} from './godotSurfaceAttach';

const scene = new THREE.Scene();
const material = new THREE.MeshBasicMaterial();

function pointsModule(): SurfaceModule & { drawPoints: ReturnType<typeof vi.fn> } {
  return { withGodotSurface: vi.fn(), drawPoints: vi.fn(() => () => {}) } as never;
}

function twoSurfaceHost(): GodotSurfaceHost {
  return new THREE.Mesh(new THREE.BufferGeometry(), [material, material]) as GodotSurfaceHost;
}

describe('godotSurfaceAttach', () => {
  it('draws the points of the draw group its attach key names', () => {
    const module = pointsModule();
    const host = twoSurfaceHost();
    godotSurfaceAttach({ attach: 'material-1' }, module, 'native', scene)(host, material);

    expect(module.drawPoints).toHaveBeenCalledWith(host, 1, material, 'native', scene, expect.any(Function));
  });

  it("draws the points of the surface's own draw group under a fade's swap", () => {
    const module = pointsModule();
    const swap: MaterialAttach = () => () => {};
    const host = twoSurfaceHost();
    godotSurfaceAttach({ attach: 'material-1', swap }, module, 'native', scene)(host, material);

    expect(module.drawPoints).toHaveBeenCalledWith(host, 1, material, 'native', scene, expect.any(Function));
  });

  it("shows a pass's points only while its own stand-in is on the host", () => {
    const module = pointsModule();
    const host = twoSurfaceHost();
    godotSurfaceAttach({ attach: 'material-1' }, module, 'native', scene)(host, material);
    const isPlaced = vi.mocked(module.drawPoints).mock.calls[0]![5] as () => boolean;
    const shownBefore = isPlaced();
    (host.material as THREE.Material[])[1] = new THREE.MeshBasicMaterial();

    expect([shownBefore, isPlaced()]).toEqual([true, false]);
  });

  it("writes Godot's attributes into a geometry that replaces the host's, before three binds it", () => {
    const module = pointsModule();
    const host = twoSurfaceHost();
    godotSurfaceAttach({ attach: 'material-1' }, module, null, scene)(host, material);
    const swapped = new THREE.PlaneGeometry();
    host.geometry = swapped;

    expect([host.geometry, vi.mocked(module.withGodotSurface).mock.lastCall?.[0]]).toEqual([
      swapped,
      swapped,
    ]);
  });

  it('places the material through the swap when the surface fades', () => {
    const swap = vi.fn<MaterialAttach>(() => () => {});
    const host = twoSurfaceHost();
    godotSurfaceAttach({ attach: 'material-1', swap }, pointsModule(), null, scene)(host, material);

    expect(swap).toHaveBeenCalledWith(host, material);
  });
});

describe('mountAttach', () => {
  it('keeps a newer material on the host when an older one detaches after it', () => {
    const host = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    const attach = mountAttach({ attach: 'material' });
    const older = new THREE.MeshBasicMaterial();
    const newer = new THREE.MeshBasicMaterial();
    const detachOlder = attach(host, older);
    attach(host, newer);

    detachOlder();

    expect(host.material).toBe(newer);
  });

  it('puts back what the host drew first once both detach out of order', () => {
    const first = new THREE.MeshBasicMaterial();
    const host = new THREE.Mesh(new THREE.BufferGeometry(), first);
    const attach = mountAttach({ attach: 'material' });
    const detachOlder = attach(host, new THREE.MeshBasicMaterial());
    const detachNewer = attach(host, new THREE.MeshBasicMaterial());

    detachOlder();
    detachNewer();

    expect(host.material).toBe(first);
  });
});
