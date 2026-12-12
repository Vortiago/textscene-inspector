import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnNode } from '../../../parser/types';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { parseSprite3D } from './parser';
import { parseLabel3D } from '../label3d/parser';
import { parseNode3D } from '../../base/node3d/parser';
import '../../../r3f/nodes/index';
import { manualCameraAt, renderScene } from '../../../r3f/testing/renderScene';

const TEXTURE_PATH = 'res://sprite.png';

function sprite(name: string, raw: Record<string, string>, children: TscnNode[] = []): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'Sprite3D',
    children,
    properties: parseSprite3D(
      { type: 'node', attributes: { type: 'Sprite3D', name } },
      { texture: 'ExtResource("1")', ...raw }
    ),
  };
}

function plainNode3D(name: string, children: TscnNode[]): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'Node3D',
    children,
    properties: parseNode3D({ type: 'node', attributes: { type: 'Node3D', name } }, {}),
  };
}

function label(name: string, children: TscnNode[]): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'Label3D',
    children,
    properties: parseLabel3D({ type: 'node', attributes: { type: 'Label3D', name } }, { text: '"x"' }),
  };
}

async function render(nodes: TscnNode[]) {
  const fake = createFakeResourceLoader();
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: 8, height: 8 };
  fake.textures.seed(TEXTURE_PATH, tex);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={fake.loader}
      scene={{
        internalResources: [],
        externalResources: [{ id: '1', type: 'Texture2D', path: TEXTURE_PATH }],
      }}
    >
      <NodeDispatcher nodes={nodes} />
    </SceneStack>
  );
  // One render, so the cull puts the material for each sprite's fade on its quad.
  await renderScene(renderer, manualCameraAt({ x: 0, y: 0, z: 5 }));
  return renderer;
}

function meshNamed(renderer: Awaited<ReturnType<typeof render>>, name: string): THREE.Mesh {
  const mesh = renderer.scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .find((m) => m.name === name);
  if (!mesh) throw new Error(`no mesh named ${name}`);
  return mesh;
}

/** The modulate the quad of `name` carries as its vertex colour, which the sprite shader reads. */
function colourOf(renderer: Awaited<ReturnType<typeof render>>, name: string): number[] {
  const colour = meshNamed(renderer, name).geometry.getAttribute('color');
  return [colour.getX(0), colour.getY(0), colour.getZ(0), colour.getW(0)];
}

/** A vertex colour channel is a byte, so it reads to within one step of its product. */
const BYTE_STEP = 1 / 255;

function expectColour(actual: number[], expected: number[]) {
  actual.forEach((channel, i) => expect(Math.abs(channel - expected[i]!)).toBeLessThanOrEqual(BYTE_STEP));
}

// Half in red and half in alpha at every level, so the product differs from both factors.
const HALF = 'Color(0.5, 1, 1, 0.5)';

describe('SpriteBase3D colour accumulation', () => {
  it('multiplies a sprite by its parent sprite, r/g/b and a', async () => {
    const renderer = await render([
      sprite('Parent', { modulate: HALF }, [sprite('Child', { modulate: HALF })]),
    ]);

    expectColour(colourOf(renderer, 'Parent'), [0.5, 1, 1, 0.5]);
    expectColour(colourOf(renderer, 'Child'), [0.25, 1, 1, 0.25]);
  });

  it('restarts at white when a plain Node3D sits between two sprites', async () => {
    // `sprite_3d.cpp:75` casts the immediate parent, and a Node3D fails the cast,
    // so the grandchild has no `parent_sprite` and accumulates from white.
    const renderer = await render([
      sprite('Parent', { modulate: HALF }, [plainNode3D('Between', [sprite('Child', { modulate: HALF })])]),
    ]);

    expectColour(colourOf(renderer, 'Child'), [0.5, 1, 1, 0.5]);
  });

  it('restarts at white when a Label3D sits between two sprites', async () => {
    // Label3D derives from GeometryInstance3D (`label_3d.h:38`), as SpriteBase3D does
    // (`sprite_3d.h:36`), so they are siblings and the cast fails here too. Its own `modulate`
    // makes it the tempting wrong answer.
    const renderer = await render([
      sprite('Parent', { modulate: HALF }, [label('Between', [sprite('Child', { modulate: HALF })])]),
    ]);

    expectColour(colourOf(renderer, 'Child'), [0.5, 1, 1, 0.5]);
  });

  it('accumulates through three sprite levels', async () => {
    const renderer = await render([
      sprite('A', { modulate: HALF }, [sprite('B', { modulate: HALF }, [sprite('C', { modulate: HALF })])]),
    ]);

    expectColour(colourOf(renderer, 'C'), [0.125, 1, 1, 0.125]);
  });

  it("does not pass the parent's transparency down", async () => {
    // `_get_color_accum` reads `modulate` only; `transparency` is a
    // per-instance GeometryInstance3D property the renderer applies locally.
    const renderer = await render([
      sprite('Parent', { modulate: 'Color(1, 1, 1, 1)', transparency: '0.5' }, [
        sprite('Child', { modulate: 'Color(1, 1, 1, 1)' }),
      ]),
    ]);

    expectColour(colourOf(renderer, 'Child'), [1, 1, 1, 1]);
  });
});
