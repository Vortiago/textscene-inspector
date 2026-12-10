import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { instanceAs } from '../testing/reactThreeTestInstance';
import { subResource } from '../../../testing/subResource';
import { TRIANGLE_OUTLINES } from '../../../r3f/controls/native/testing/triangleOutlines';
import LabelGlyphs from './LabelGlyphs';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { withGeometryInstance } from '../../../r3f/visibilityRange/geometryInstance';
import type { TscnInternalResource } from '../../../parser/types';
import type { Label3DProperties } from './types';
import { labelProperties } from './testing/labelProperties';
import { mountedGlyphSlots } from './testing/mountedGlyphSlots';
import { AlphaCutMode } from '../../../godot/rendering/materials/alphaCut';

vi.mock('../../../r3f/materials/BaseMaterialSlot', async () => ({
  BaseMaterialSlot: (await import('./testing/mountedGlyphSlots')).RecordingBaseMaterialSlot,
}));

// One triangle for each glyph of the bundled font, so no test decodes the font.
vi.mock('../../../r3f/controls/native/text/sceneFontOutlines', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  peekOutlines: () => TRIANGLE_OUTLINES,
}));

const INTERNALS: readonly TscnInternalResource[] = [
  subResource('StandardMaterial3D', 'Mat_override', { albedo_color: 'Color(1, 0, 0, 1)' }),
  subResource('StandardMaterial3D', 'Mat_overlay', { albedo_color: 'Color(0, 0, 1, 1)' }),
];

const ScopedGlyphs = withGeometryInstance(({ node }: NodeComponentProps) => (
  <LabelGlyphs nodeRef={{ current: null }} properties={node.properties as Label3DProperties} />
));

/** Every mesh an outlined one-line label draws, in scene-graph order. */
async function drawnMeshes(overrides: Partial<Label3DProperties>): Promise<THREE.Mesh[]> {
  mountedGlyphSlots.length = 0;
  const properties = labelProperties({ outline_size: 8, ...overrides });
  const node = { name: 'L', type: 'Label3D', rawProperties: {}, children: [], properties };
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={INTERNALS}>
      <ScopedGlyphs node={node} />
    </SceneResourcesProvider>
  );
  return renderer.scene.findAllByType('Mesh').map((mesh) => instanceAs<THREE.Mesh>(mesh));
}

function vertexCountOf(mesh: THREE.Mesh): number {
  return mesh.geometry.getAttribute('position').count;
}

/** The RGBA bytes the first vertex of `mesh` holds as its colour. */
function firstVertexColourOf(mesh: THREE.Mesh): number[] {
  return Array.from(mesh.geometry.getAttribute('color').array.slice(0, 4));
}

describe('<LabelGlyphs> instance materials', () => {
  it("gives each glyph mesh the node's instance uniform slots", async () => {
    const drawn = await drawnMeshes({});
    const slots = new Set(drawn.map((mesh) => mesh.userData.godotInstanceUniforms));

    expect([...slots]).toEqual([expect.any(Object)]);
  });

  it('draws the glyph material on the outline and the fill when the node sets neither', async () => {
    await drawnMeshes({});

    expect(mountedGlyphSlots).toHaveLength(2);
  });

  it('draws material_override on both surfaces in place of the glyph material', async () => {
    const drawn = await drawnMeshes({ materialOverride: 'SubResource("Mat_override")' });

    expect(drawn).toHaveLength(2);
    expect(mountedGlyphSlots).toHaveLength(0);
  });

  it('draws material_overlay as a second draw of each surface, over the glyph material', async () => {
    const drawn = await drawnMeshes({ materialOverlay: 'SubResource("Mat_overlay")' });

    expect(drawn).toHaveLength(4);
    expect(mountedGlyphSlots).toHaveLength(2);
  });

  it('draws one line quad for each surface when the node sets neither', async () => {
    const drawn = await drawnMeshes({});

    expect(drawn.map(vertexCountOf)).toEqual([4, 4]);
  });

  it('fills one quad for each glyph under material_override, as the mesh of Godot holds them', async () => {
    const drawn = await drawnMeshes({ materialOverride: 'SubResource("Mat_override")' });

    expect(drawn.map(vertexCountOf)).toEqual([8, 8]);
  });

  it('fills one quad for each glyph with material_overlay, over the line quad of the glyph material', async () => {
    const [outline, outlineOverlay, fill, fillOverlay] = await drawnMeshes({
      materialOverlay: 'SubResource("Mat_overlay")',
    });

    expect([outline!, fill!].map(vertexCountOf)).toEqual([4, 4]);
    expect([outlineOverlay!, fillOverlay!].map(vertexCountOf)).toEqual([8, 8]);
  });

  it('fills the glyph quads with the overlay of an overridden label too', async () => {
    const drawn = await drawnMeshes({
      materialOverride: 'SubResource("Mat_override")',
      materialOverlay: 'SubResource("Mat_overlay")',
    });

    expect(drawn.map(vertexCountOf)).toEqual([8, 8, 8, 8]);
  });

  it('holds the modulate of each surface as the vertex colour of its glyph quads, cut to a byte', async () => {
    const [outline, fill] = await drawnMeshes({
      materialOverride: 'SubResource("Mat_override")',
      modulate: { r: 1, g: 0.5, b: 0, a: 1 },
      outline_modulate: { r: 0, g: 0, b: 1, a: 0.25 },
    });

    expect([outline!, fill!].map(firstVertexColourOf)).toEqual([
      [0, 0, 255, 63],
      [255, 127, 0, 255],
    ]);
  });

  it('sorts an opaque overlay of a cut label after the surface it covers', async () => {
    const [outline, outlineOverlay, fill, fillOverlay] = await drawnMeshes({
      alpha_cut: AlphaCutMode.DISCARD,
      materialOverlay: 'SubResource("Mat_overlay")',
    });

    expect(outlineOverlay!.renderOrder).toBeGreaterThan(outline!.renderOrder);
    expect(fillOverlay!.renderOrder).toBeGreaterThan(fill!.renderOrder);
  });

  it('drops the render priorities of the glyph material under an override', async () => {
    const drawn = await drawnMeshes({
      materialOverride: 'SubResource("Mat_override")',
      render_priority: 5,
      outline_render_priority: -5,
    });

    expect(drawn.map((mesh) => Math.round(mesh.renderOrder))).toEqual([0, 0]);
  });

  it('receives shadows as the override does, whatever the glyph material would', async () => {
    const own = await drawnMeshes({});
    const overridden = await drawnMeshes({ materialOverride: 'SubResource("Mat_override")' });

    expect(own.map((mesh) => [mesh.castShadow, mesh.receiveShadow])).toEqual([
      [true, false],
      [true, false],
    ]);
    expect(overridden.map((mesh) => [mesh.castShadow, mesh.receiveShadow])).toEqual([
      [true, true],
      [true, true],
    ]);
  });
});
