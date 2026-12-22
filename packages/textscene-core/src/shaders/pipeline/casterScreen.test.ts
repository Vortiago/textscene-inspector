import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readCasterScreen, setCasterScreenSide } from './casterScreen';

describe('the screen a shadow caster sees', () => {
  it('uses both dimensions of an ordinary framebuffer', () => {
    const target = new THREE.WebGLRenderTarget(2048, 1024);
    const size = new THREE.Vector2();
    readCasterScreen(target, size);
    expect(size.toArray()).toEqual([2048, 1024]);
    target.dispose();
  });

  it('follows the current view and leaves another target alone', () => {
    const shared = new THREE.WebGLRenderTarget(2048, 2048);
    const cube = new THREE.WebGLCubeRenderTarget(256);
    const size = new THREE.Vector2();
    setCasterScreenSide(shared, 512);
    readCasterScreen(shared, size);
    expect(size.toArray()).toEqual([512, 512]);
    readCasterScreen(cube, size);
    expect(size.toArray()).toEqual([256, 256]);
    setCasterScreenSide(shared, 1024);
    readCasterScreen(shared, size);
    expect(size.toArray()).toEqual([1024, 1024]);
    expect([shared.width, shared.height]).toEqual([2048, 2048]);
    shared.dispose();
    cube.dispose();
  });
});
