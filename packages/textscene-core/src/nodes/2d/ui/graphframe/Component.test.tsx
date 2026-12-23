/**
 * `<GraphFrame>` render contract: panel/titlebar chrome at the band the solve hands it and
 * resizer. Structure and tint only: the golden images own the pixels.
 */
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { staticSnapshot } from '../../../../resources/reading/staticSnapshot.testkit';
import { referenceIn } from '../../../../resources/reading/scopedReference.testkit';
import { STYLE_BOX } from '../../../../resources/styles/stylebox/kind';
import { drawnStyleBox } from '../../../../r3f/controls/native/testing/drawnStyleBox';
import { painterEnv } from '../../../../r3f/controls/native/testing/painterProps';
import { emptyIcon } from '../../../../r3f/controls/native/testing/ownIcon';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import { GraphFrame } from './Component';
import { countTintSplit, splitTints } from '../../../../r3f/controls/native/testing/tintSplit';
import type { GraphFrameProperties } from './types';
import { bundledRunOf, bundledRunMeshes } from '../../../../r3f/controls/native/testing/bundledRunStub';
import { titlebarBandHeightChannel } from '../graphelement/graphTitlebar';

// A run of the bundled face is a stub mesh that carries its props, so no test decodes the font.
vi.mock('../../../../r3f/controls/native/text/BundledCanvasRun', async () => ({
  default: (await import('../../../../r3f/controls/native/testing/bundledRunStub')).BundledRunStub,
}));

const RECT: Rect2 = { x: 0, y: 0, w: 200, h: 100 };

/** The band the solve hands the painter: the 23 px line of the default title font and the 4 px box margins. */
const BAND = titlebarBandHeightChannel.seal(31);

type Rendered = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** The default `titlebar` is a `StyleBoxEmpty` (`make_empty_stylebox`), which paints no mesh, so a test of the band gives it a box. */
function graphFrame(properties: Partial<GraphFrameProperties> = {}): SolveNode {
  const node: TscnNode = controlNode('F', 'GraphFrame', { name: 'F', ...properties });
  return withThemeItems({ ...emptySolveNode(), path: 'F', node, styleBoxes: { titlebar: drawnStyleBox() } });
}

function chromeMeshes(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter((m) => (m.geometry as THREE.BufferGeometry).attributes.color !== undefined);
}

function iconMeshes(scene: Rendered['scene']) {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter(
      (m) =>
        (m.geometry as THREE.BufferGeometry).attributes.color === undefined && bundledRunOf(m) === undefined
    );
}

/** A `panel` slot holding a StyleBoxTexture, as a themed project would author. */
function texturePanel(properties: Partial<GraphFrameProperties> = {}): SolveNode {
  const n = graphFrame(properties);
  return {
    ...n,
    styleBoxes: {
      ...n.styleBoxes,
      panel: staticSnapshot({}).read(
        referenceIn(
          'SubResource("frame")',
          [{ id: '1', path: 'res://frame.png', type: 'Texture2D' }],
          [
            {
              id: 'frame',
              type: 'StyleBoxTexture',
              data: {
                texture: 'ExtResource("1")',
                texture_margin_left: '4',
                texture_margin_top: '4',
                texture_margin_right: '4',
                texture_margin_bottom: '4',
              },
            },
          ]
        ),
        STYLE_BOX
      ).value!,
    },
  };
}

describe('<GraphFrame> — the two tint arms (graph_frame.cpp:113-126)', () => {
  it.each([
    ['StyleBoxLine', true],
    ['StyleBoxLine', false],
    ['StyleBoxEmpty', true],
    ['StyleBoxEmpty', false],
  ])('draws no body panel for a %s, with tinting on: %s', async (type, tintColorEnabled) => {
    const node = graphFrame({ tintColorEnabled });
    const box = [{ id: 'box', type, data: { thickness: '4' } }];
    const panel = staticSnapshot({}).read(referenceIn('SubResource("box")', [], box), STYLE_BOX).value!;
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame
        {...painterEnv()}
        meta={BAND}
        solveNode={{ ...node, styleBoxes: { ...node.styleBoxes, panel } }}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(chromeMeshes(renderer.scene)).toHaveLength(1);
  });

  /**
   * `:126`: the untinted arm draws `sb_panel_flat` alone, so a StyleBoxTexture
   * `panel` is not drawn, as in the engine, but the titlebar still is. The tinted
   * arm (`:120-124`) multiplies the texture by `tint_color`, where the flat arm
   * substitutes `bg_color`. It needs a resolved texture, so `StyleBoxQuad`'s tests own it.
   */
  it('draws no body panel for a texture slot when tinting is off', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame {...painterEnv()} meta={BAND} solveNode={texturePanel()} rect={RECT} renderOrder={0} />
    );
    expect(chromeMeshes(renderer.scene)).toHaveLength(1);
  });
});

describe('<GraphFrame> (isolated painter contract)', () => {
  it('anchors the reported resizer size before adding its atlas margin', async () => {
    const resizer = emptyIcon({ region: 'Rect2(1, 2, 29, 15)', margin: 'Rect2(3, 2, 4, 6)' });
    const n = {
      ...graphFrame({ resizable: true, autoshrinkEnabled: false }),
      icons: { resizer },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame {...painterEnv()} meta={BAND} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const [mesh] = iconMeshes(renderer.scene);
    expect(mesh!.parent!.position.toArray()).toEqual([170, -81, 0]);
    expect((mesh!.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 29, height: 15 });
    await renderer.unmount();
  });

  it('draws exactly two chrome meshes (panel + titlebar) with no title', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame {...painterEnv()} meta={BAND} solveNode={graphFrame()} rect={RECT} renderOrder={0} />
    );
    expect(chromeMeshes(renderer.scene)).toHaveLength(2);
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(0);
  });

  it('draws no title text: the internal title_label draws it', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame
        {...painterEnv()}
        meta={BAND}
        solveNode={graphFrame({ title: 'Hello' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(bundledRunMeshes(renderer.scene)).toHaveLength(0);
  });

  it('draws no resizer when resizable is unset', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame {...painterEnv()} meta={BAND} solveNode={graphFrame()} rect={RECT} renderOrder={0} />
    );
    expect(iconMeshes(renderer.scene)).toHaveLength(0);
  });

  it('draws no resizer when resizable is true but autoshrink_enabled stays at its true default', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame
        {...painterEnv()}
        meta={BAND}
        solveNode={graphFrame({ resizable: true })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(iconMeshes(renderer.scene)).toHaveLength(0);
  });

  it('draws the resizer only when resizable AND autoshrink_enabled=false (graph_frame.cpp:133)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame
        {...painterEnv()}
        meta={BAND}
        solveNode={graphFrame({ resizable: true, autoshrinkEnabled: false })}
        rect={RECT}
        renderOrder={0}
      />
    );
    expect(iconMeshes(renderer.scene)).toHaveLength(1);
  });
});

describe('<GraphFrame> chrome placement', () => {
  /** World Y of a mesh, in three space (Godot Y-down is negated by the painter). */
  function worldY(scene: Rendered['scene'], mesh: THREE.Mesh) {
    scene.instance.updateMatrixWorld(true);
    return mesh.getWorldPosition(new THREE.Vector3()).y;
  }

  /** A mesh's own height, from its geometry bounding box. */
  function meshHeight(mesh: THREE.Mesh) {
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox!;
    return bb.max.y - bb.min.y;
  }

  it('draws the body panel BELOW the titlebar, not over it (graph_frame.cpp:106-110)', async () => {
    // `Rect2 body_rect(Point2(0, titlebar_rect.size.height), body_size)`.
    // `StyleBoxQuad` takes only a size, so the offset has to come from the
    // group around it.
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame
        {...painterEnv()}
        meta={BAND}
        solveNode={graphFrame({ title: 'F' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const [body, titlebar] = chromeMeshes(renderer.scene);
    expect(worldY(renderer.scene, titlebar!)).toBe(0);
    expect(worldY(renderer.scene, body!)).toBe(-meshHeight(titlebar!));
    expect(meshHeight(titlebar!)).toBeGreaterThan(0);
  });
});

describe('<GraphFrame> — self_modulate', () => {
  it('tints the panel and the title bar with tint, and nothing with childTint', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <GraphFrame
        {...painterEnv()}
        meta={BAND}
        {...splitTints}
        solveNode={graphFrame({ title: 'Hello' })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const split = countTintSplit(renderer.scene);
    expect(split.own).toBeGreaterThan(0);
    expect(split.child).toBe(0);
  });
});
