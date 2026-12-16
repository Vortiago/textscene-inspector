/**
 * `<VSlider>`: the axis-swapped twin of `hslider/Component.test.tsx` (read its doc first). The
 * part count and order match, but the grabber travels bottom to top and ticks draw the
 * `vslider_tick` icon.
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { VSlider } from './Component';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { SLIDER_TICK_ICONS } from '../../../../r3f/controls/native/themeIcons';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import { themeIconSource } from '../../../../r3f/controls/native/themeIconSource';
import { emptyIcon, findIconMeshes } from '../../../../r3f/controls/native/testing/ownIcon';
import { parseVSlider } from './parser';

function solveNode(properties: Record<string, unknown>): SolveNode {
  return withThemeItems({
    ...emptySolveNode(),
    path: 'S',
    node: controlNode('S', 'VSlider', { name: 'S', ...properties }) as TscnNode,
  });
}

const RECT = { x: 0, y: 0, w: 40, h: 300 };

describe('<VSlider>', () => {
  it.each([false, true])(
    'moves an odd tick through left, both and centre on a live edit (atlas %s)',
    async (atlas) => {
      const tick = emptyIcon(atlas ? {} : undefined, 'GradientTexture2D', [33, 17]);
      const grabber = emptyIcon(undefined, 'GradientTexture2D', [16, 16]);
      const scene = (position: string) => {
        const props = parseVSlider(
          { type: 'node', attributes: {} },
          { tick_count: '3', ticks_position: position }
        );
        const n = { ...solveNode({ ...props }), icons: { tick, grabber } };
        return <VSlider {...painterEnv()} solveNode={n} rect={{ ...RECT, w: 100, h: 220 }} renderOrder={0} />;
      };
      const renderer = await ReactThreeTestRenderer.create(scene('1'));
      const ticks = () =>
        findIconMeshes(renderer.scene)
          .slice(0, -1)
          .map((mesh) => {
            mesh.updateWorldMatrix(true, false);
            const bounds = new THREE.Box3().setFromObject(mesh);
            return [bounds.min.x, -bounds.max.y, mesh.matrixWorld.elements[0]];
          });
      expect(ticks()).toEqual([[13, 102, -1]]);
      await renderer.update(scene('2'));
      expect(ticks()).toEqual([
        [54, 102, 1],
        [13, 102, -1],
      ]);
      await renderer.update(scene('3'));
      expect(ticks()).toEqual([[33, 102, 1]]);
      await renderer.update(scene('0'));
      expect(ticks()).toEqual([[54, 102, 1]]);
      await renderer.unmount();
    }
  );

  it('mirrors an asymmetric margin around the whole tick and reuses the sheet window', async () => {
    const tick = emptyIcon({ region: 'Rect2(1, 2, 32, 16)', margin: 'Rect2(3, 2, 4, 6)' });
    const n = { ...solveNode({ tickCount: 3, ticksPosition: 2 }), icons: { tick } };
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider {...painterEnv()} solveNode={n} rect={{ ...RECT, w: 100, h: 220 }} renderOrder={0} />
    );
    const icons = findIconMeshes(renderer.scene);
    expect(icons).toHaveLength(3);
    const [right, left] = icons;
    expect(right!.parent!.position.toArray()).toEqual([57, -101, 0]);
    expect(left!.parent!.position.toArray()).toEqual([43, -101, 0]);
    expect(left!.parent!.scale.x).toBe(-1);
    expect((left!.material as THREE.MeshBasicMaterial).map).toBe(
      (right!.material as THREE.MeshBasicMaterial).map
    );
    await renderer.unmount();
  });

  it.each([-15.5, -17])('keeps only the right tick with a width margin of %s', async (margin) => {
    const tick = emptyIcon(
      { region: 'Rect2(0, 0, 16, 32)', margin: `Rect2(0, 0, ${margin}, 0)` },
      'NoiseTexture2D',
      [32, 32]
    );
    const n = { ...solveNode({ tickCount: 3, ticksPosition: 2, value: 25 }), icons: { tick } };
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const ticks = findIconMeshes(renderer.scene).slice(0, -1);
    expect(ticks.map((mesh) => mesh.parent!.position.toArray())).toEqual([[24, -134, 0]]);
    expect((ticks[0]!.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 16, height: 32 });
    await renderer.unmount();
  });

  it('centres an odd height tick before adding the atlas margin', async () => {
    const tick = emptyIcon({ region: 'Rect2(1, 2, 12, 29)', margin: 'Rect2(3, 1, 4, 4)' });
    const n = { ...solveNode({ tickCount: 3 }), icons: { tick } };
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const [mesh] = findIconMeshes(renderer.scene);
    expect(mesh!.parent!.position.toArray()).toEqual([27, -135, 0]);
    expect((mesh!.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 12, height: 29 });
    await renderer.unmount();
  });

  it('draws exactly three meshes (track, fill, grabber) with no tick_count', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(3);
  });

  it('puts the grabber flush BOTTOM at value=min_value — bottom edge === rect height (axis swap)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    const groups = renderer.scene.findAllByType('Group');
    const grabberGroup = groups[groups.length - 1]!;
    // x is not flipped (only y is, group position = [x, -y, 0]): x = trunc(40/2) - trunc(16/2) = 12.
    // y = 300 - 0*areasize - 16 = 284; -y (three space) = -284; 284 + 16 = 300 = RECT.h.
    expect(grabberGroup.instance.position.x).toBeCloseTo(12);
    expect(grabberGroup.instance.position.y).toBeCloseTo(-284);
  });

  it('puts the grabber flush TOP at value=max_value', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider {...painterEnv()} solveNode={solveNode({ value: 100 })} rect={RECT} renderOrder={0} />
    );
    const groups = renderer.scene.findAllByType('Group');
    const grabberGroup = groups[groups.length - 1]!;
    // areasize = 300 - 16 = 284; y = 300 - 1*284 - 16 = 0.
    expect(grabberGroup.instance.position.y).toBeCloseTo(0);
  });

  it('wears the vslider_tick icon (8x4), not hslider_tick (4x8)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider
        {...painterEnv()}
        solveNode={solveNode({ tickCount: 3, ticksOnBorders: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const meshes = renderer.scene.findAllByType('Mesh');
    // meshes: [track, fill, tick0, tick1, tick2, grabber]. Index 2 is a tick mesh.
    const tickMesh = meshes[2]!.instance as THREE.Mesh;
    const geometry = tickMesh.geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBe(8);
    expect(geometry.parameters.height).toBe(4);
    const material = tickMesh.material as THREE.MeshBasicMaterial;
    expect((material.map!.image as HTMLImageElement).src).toBe(themeIconSource(SLIDER_TICK_ICONS.vslider, 1));
  });

  it('forwards renderOrder to every mesh it draws', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <VSlider
        {...painterEnv()}
        solveNode={solveNode({ tickCount: 3, ticksOnBorders: true })}
        rect={RECT}
        renderOrder={9}
      />
    );
    for (const mesh of renderer.scene.findAllByType('Mesh')) {
      expect(mesh.instance.renderOrder).toBe(9);
    }
  });

  it('draws every part through the walker-composed tint', async () => {
    const untinted = await ReactThreeTestRenderer.create(
      <VSlider {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    const tinted = await ReactThreeTestRenderer.create(
      <VSlider
        {...painterEnv()}
        tint={painterTint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })}
        solveNode={solveNode({})}
        rect={RECT}
        renderOrder={0}
      />
    );
    // The StyleBox parts compose in sRGB, so halving the tint halves the
    // vertex attribute the fragment shader decodes.
    const trackChannel = (r: typeof untinted) =>
      (
        ((r.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh).geometry as THREE.BufferGeometry)
          .attributes.color as THREE.BufferAttribute
      ).getX(0);
    expect(trackChannel(untinted)).toBeGreaterThan(0);
    expect(trackChannel(tinted)).toBeCloseTo(trackChannel(untinted) * 0.5, 6);

    // The grabber icon has no theme colour of its own, so it takes the
    // already-linear tint directly.
    const grabberChannel = (r: typeof untinted) => {
      const meshes = r.scene.findAllByType('Mesh');
      return ((meshes[meshes.length - 1]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial).color
        .r;
    };
    expect(grabberChannel(untinted)).toBeCloseTo(1, 6);
    expect(grabberChannel(tinted)).toBeCloseTo(
      new THREE.Color().setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace).r,
      6
    );
  });
});
