import { expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';

export function describeHeldElements(
  Holder: () => null,
  Element: new () => THREE.Object3D,
  count: (scene: THREE.Scene) => number
): void {
  it('has no rows before a holder mounts', () => {
    expect(count(new THREE.Scene())).toBe(0);
  });

  it('counts a hidden subtree across the mask boundary in both directions', async () => {
    const renderer = await ReactThreeTestRenderer.create(<Holder />);
    const scene = renderer.scene.instance as THREE.Scene;
    try {
      const parent = new THREE.Group();
      parent.visible = false;
      parent.add(...Array.from({ length: 32 }, () => new Element()));
      scene.add(parent);
      expect(count(scene)).toBe(32);
      const extra = new Element();
      parent.add(extra);
      expect(count(scene)).toBe(33);
      parent.remove(extra);
      expect(count(scene)).toBe(32);
    } finally {
      await renderer.unmount();
    }
  });

  it('releases the count when the last holder leaves', async () => {
    const renderer = await ReactThreeTestRenderer.create(<Holder />);
    const scene = renderer.scene.instance as THREE.Scene;
    scene.add(new Element());
    const held = count(scene);
    await renderer.unmount();
    expect(held).toBe(1);
    expect(count(scene)).toBe(0);
  });
}
