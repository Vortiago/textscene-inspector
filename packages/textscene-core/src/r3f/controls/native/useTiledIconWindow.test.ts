import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import * as THREE from 'three';
import type { IconView } from './useIconTexture';
import { useTiledIconWindow } from './useTiledIconWindow';

const project = vi.hoisted(() => ({ themeScale: 1 }));

vi.mock('../../contexts/ProjectSettingsContext', () => ({
  useProjectSettings: () => ({ themeScale: project.themeScale }),
}));

afterEach(() => {
  project.themeScale = 1;
});

const TILED_SIZE = { x: 90, y: 30 };
const AUTHORED_SIZE = { x: 20, y: 10 };

/** The repeat of `icon` after the hook ran with `tiledSize`. */
function repeatOf(icon: IconView, tiledSize: typeof TILED_SIZE | undefined): number[] {
  renderHook(() => useTiledIconWindow(icon, tiledSize, AUTHORED_SIZE));
  return icon.texture.repeat.toArray();
}

describe('useTiledIconWindow', () => {
  it('repeats a default icon by its authored size, from the top left', () => {
    const icon = { texture: new THREE.Texture() };
    expect(repeatOf(icon, TILED_SIZE)).toEqual([4.5, 3]);
    expect(icon.texture.offset.toArray()).toEqual([0, -2]);
  });

  it('repeats a default icon by its size at the theme scale', () => {
    project.themeScale = 2;
    expect(repeatOf({ texture: new THREE.Texture() }, TILED_SIZE)).toEqual([2.25, 1.5]);
  });

  it('leaves an icon of a theme, which holds its own repeat', () => {
    expect(repeatOf({ texture: new THREE.Texture(), size: { x: 3, y: 3 } }, TILED_SIZE)).toEqual([1, 1]);
  });

  it('leaves a default icon that stretches', () => {
    expect(repeatOf({ texture: new THREE.Texture() }, undefined)).toEqual([1, 1]);
  });

  it('accepts an icon that is still loading', () => {
    expect(() => renderHook(() => useTiledIconWindow(null, TILED_SIZE, AUTHORED_SIZE))).not.toThrow();
  });
});
