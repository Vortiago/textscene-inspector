import { describe, expect, it, vi } from 'vitest';
import { makeNode } from '../../../parser/testing/parserKit';
import type { LiveNode } from '../../../resources/liveNode';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import '../../../nodes/node/index';
import { glbSceneRootChildren, withImportedPlacement, withImportedVisibility } from './importedNodes';

const { transform3DText } = vi.hoisted(() => ({ transform3DText: vi.fn() }));
vi.mock('../../../godot/variant/transform3DVariant', async (importActual) => {
  const actual = await importActual<typeof import('../../../godot/variant/transform3DVariant')>();
  transform3DText.mockImplementation(actual.transform3DText);
  return { ...actual, transform3DText };
});

const load = (glb: ArrayBuffer) => createGLBMesh(glb, NO_SIDECAR);
const namesOf = (nodes: readonly LiveNode[]) => nodes.map((node) => node.name);
const node = (name: string, extra: Partial<LiveNode> = {}) => ({ ...makeNode(name, 'Node'), ...extra });
const NOTHING = { overrides: [], attached: [], rest: [] };

/** The nodes A and B below the root, and an AnimationPlayer after them. */
const loadPlain = () => load(animatedGlb(nodesGlb([{ name: 'A', translation: [1, 2, 3] }, { name: 'B' }])));

describe('glbSceneRootChildren', () => {
  it('lists the imported nodes, the AnimationPlayer last', async () => {
    expect(glbSceneRootChildren(await loadPlain()).map(({ name, type }) => [name, type])).toEqual([
      ['A', 'Node3D'],
      ['B', 'Node3D'],
      ['AnimationPlayer', 'AnimationPlayer'],
    ]);
  });

  it('keeps the text and the parsed value of a transform equal under a baked root scale', async () => {
    const root = await loadPlain();
    applyRootScale(root, { scale: 2, bake: true });
    const [a, b] = glbSceneRootChildren(root);
    expect(a!.rawProperties).toEqual({ transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 4, 6)' });
    expect(a!.properties.transform).toMatchObject({ origin: { x: 2, y: 4, z: 6 } });
    expect(b!.rawProperties).toEqual({});
  });

  it('writes the text of an import transform once, for the first reader', async () => {
    transform3DText.mockClear();
    const [a] = glbSceneRootChildren(await loadPlain());
    expect(transform3DText).not.toHaveBeenCalled();
    expect(a!.rawProperties.transform).toBe('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)');
    expect(a!.rawProperties.transform).toBeDefined();
    expect(transform3DText).toHaveBeenCalledTimes(1);
  });

  it('shares one frozen list between the clones of a GLB', async () => {
    const root = await load(RIG_GLB);
    const children = glbSceneRootChildren(root);
    expect(glbSceneRootChildren(root)).toBe(children);
    expect(glbSceneRootChildren(cloneWithMaterials(root))).toBe(children);
    expect(() => children.push(children[0]!)).toThrow(TypeError);
    expect(() => children[0]!.children.push(children[0]!)).toThrow(TypeError);
  });

  it('leaves the shared list without the nodes one instance adds', async () => {
    const root = await loadPlain();
    const attached = [node('Marker', { glbTargetPath: 'A' })];
    const [a] = glbSceneRootChildren(root, { ...NOTHING, attached, rest: [node('Host')] });
    expect(namesOf(a!.children)).toEqual(['Marker']);
    expect(namesOf(glbSceneRootChildren(root))).toEqual(['A', 'B', 'AnimationPlayer']);
    expect(glbSceneRootChildren(root)[0]!.children).toEqual([]);
  });
});

// packed_scene.cpp:541-545
describe("the host's own children of a GLB root", () => {
  const withHost = async (...rest: LiveNode[]) =>
    namesOf(glbSceneRootChildren(await loadPlain(), { ...NOTHING, rest }));

  it.each([
    ['after the AnimationPlayer with no index', [node('Host')], ['A', 'B', 'AnimationPlayer', 'Host']],
    ['at its index', [node('Host', { index: 1 })], ['A', 'Host', 'B', 'AnimationPlayer']],
    [
      'in turn, as the loader adds them',
      [node('First'), node('Second', { index: 0 })],
      ['Second', 'A', 'B', 'AnimationPlayer', 'First'],
    ],
    ['last with an index past the end', [node('Host', { index: 9 })], ['A', 'B', 'AnimationPlayer', 'Host']],
  ])('stand %s', async (_, rest, expected) => {
    expect(await withHost(...rest)).toEqual(expected);
  });
});

describe('withImportedPlacement', () => {
  const scaledRoot = async () => {
    const root = await loadPlain();
    applyRootScale(root, { scale: 0.5, bake: false });
    return root;
  };
  const HALF = 'Transform3D(0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0)';

  it('gives an instance the scale the import leaves on the root', async () => {
    const placed = withImportedPlacement(node('Model'), await scaledRoot());
    expect(placed.rawProperties.transform).toBe(HALF);
    expect(placed.properties.transform).toMatchObject({ basis_x: { x: 0.5 } });
  });

  it('keeps the transform its heading writes', async () => {
    const model = node('Model', {
      rawProperties: { transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 0, 0)' },
    });
    expect(withImportedPlacement(model, await scaledRoot())).toBe(model);
  });

  it('is the node itself where the root of the import stands at the identity', async () => {
    const model = node('Model');
    expect(withImportedPlacement(model, await loadPlain())).toBe(model);
  });
});

describe('withImportedVisibility', () => {
  const loadSingle = (visible: boolean) =>
    createGLBMesh(
      nodesGlb(
        [{ name: 'Top', children: [1], extensions: { KHR_node_visibility: { visible } } }, { name: 'Leaf' }],
        {
          extensionsUsed: ['GODOT_single_root', 'KHR_node_visibility'],
        }
      ),
      NO_SIDECAR
    );

  it('hides an instance whose root the import hides', async () => {
    const model = withImportedVisibility(node('Model'), await loadSingle(false));
    expect(model.rawProperties.visible).toBe('false');
    expect(model.properties.visible).toBe(false);
  });

  it('keeps the visible that its heading writes', async () => {
    const model = node('Model', { rawProperties: { visible: 'true' } });
    expect(withImportedVisibility(model, await loadSingle(false))).toBe(model);
  });

  it('is the node itself where the import shows the root', async () => {
    const model = node('Model');
    expect(withImportedVisibility(model, await loadSingle(true))).toBe(model);
  });
});
