import { describe, expect, it } from 'vitest';
import { drawsInWorkspace } from './nodeWorkspaceVisibility';

import './nodes/index';

describe('drawsInWorkspace of the 3D canvas', () => {
  it('leaves 2D world content to the 2D canvas', () => {
    expect(drawsInWorkspace('Sprite2D', '3d')).toBe(false);
  });

  it('leaves Control UI to the 2D canvas', () => {
    expect(drawsInWorkspace('Label', '3d')).toBe(false);
  });

  it('draws a SubViewportContainer, whose sub-viewport 3D content Godot draws in its 3D view', () => {
    expect(drawsInWorkspace('SubViewportContainer', '3d')).toBe(true);
  });

  it('draws 3D content', () => {
    expect(drawsInWorkspace('MeshInstance3D', '3d')).toBe(true);
  });
});

// The 2D canvas mounts each type the 3D editor does not claim.
describe('drawsInWorkspace of the 2D canvas', () => {
  it('leaves registered 3D content to the 3D canvas', () => {
    expect(drawsInWorkspace('MeshInstance3D', '2d')).toBe(false);
  });

  it('draws 2D content', () => {
    expect(drawsInWorkspace('Sprite2D', '2d')).toBe(true);
  });

  it('mounts a plain Node', () => {
    expect(drawsInWorkspace('Node', '2d')).toBe(true);
  });

  it('mounts a SubViewport, though it is registered', () => {
    expect(drawsInWorkspace('SubViewport', '2d')).toBe(true);
  });

  it('mounts an unknown type', () => {
    expect(drawsInWorkspace('SomeFutureNode', '2d')).toBe(true);
  });
});
