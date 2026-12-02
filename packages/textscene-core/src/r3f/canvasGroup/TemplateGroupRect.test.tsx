import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { PlaceGroupRect } from './CompositeGroupRect';
import { TemplateGroupRect } from './TemplateGroupRect';

vi.mock('../canvasRenderer/canvasNodesHandler', () => ({ useNodesHandler: () => 'loading' }));
vi.mock('../projectShaderOptions', () => ({ useProjectShaderOptions: () => ({}) }));

const PLAIN = {
  code: 'shader_type canvas_item;\n',
  file: 'res://plain.gdshader',
  parameters: {},
  textures: {},
};
const RECT = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(8, 4, 0));

describe('TemplateGroupRect', () => {
  it('places the classic rect while its shader has no draw', async () => {
    const place = { current: (() => {}) as PlaceGroupRect };
    const fallback = { current: vi.fn<PlaceGroupRect>() };
    await ReactThreeTestRenderer.create(
      <TemplateGroupRect
        finalModulate={{ r: 1, g: 1, b: 1, a: 1 }}
        sampler={{ filter: 0, repeat: 0 }}
        composite={null}
        plain={PLAIN}
        buffer={new THREE.Texture()}
        place={place}
        fallback={fallback}
      />
    );

    place.current(RECT, false);

    expect(fallback.current).toHaveBeenCalledWith(RECT, false);
  });
});
