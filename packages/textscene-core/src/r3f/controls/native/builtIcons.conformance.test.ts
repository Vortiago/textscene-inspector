import { describe, expect, it } from 'vitest';
import '../index';
import { parseBareNode } from '../testing/probeScene';
import { internalControlsOf } from './internalControls';
import { nativeTheme } from './nativeTheme';
import { controlProps, type SolveNode, type ThemedIconRef } from './solveTree';
import { controlSolverRegistry, type TextureSlotRequest } from './solverRegistry';
import { sizedIcon } from './testing/ownIcon';
import { solveNode, withThemeItems } from './testing/solveNode';

const ICON = sizedIcon([30, 30]);
/** A Theme that gives every icon of every type. */
const EVERY_ICON = new Proxy({} as Record<string, ThemedIconRef>, { get: () => ICON });

/** The properties that make an owner build its optional Controls, by owner type. */
const OWNERS: Record<string, object> = {
  AcceptDialog: {},
  ConfirmationDialog: {},
  FileDialog: {
    options: [
      { name: 'Toggle', values: [], defaultIndex: 1 },
      { name: 'Choice', values: ['x', 'y'], defaultIndex: 0 },
    ],
  },
  ColorPicker: {},
  GraphEdit: {},
  GraphFrame: { title: 'Frame' },
  GraphNode: { title: 'Node' },
};

function owner(type: string): SolveNode {
  const bare = parseBareNode(type);
  const node = { ...bare, properties: { ...bare.properties, ...OWNERS[type] } };
  return withThemeItems({ ...solveNode(), path: type, node });
}

function withDescendants(node: SolveNode): SolveNode[] {
  return [node, ...node.children.flatMap(withDescendants)];
}

const namedKeys = (requests: readonly TextureSlotRequest[] = []) =>
  requests.filter(({ ref }) => ref).map(({ key }) => key);

/** The slot each built Control without a variation asks for on its own, under the key its owner uses. */
function builtSlotKeys(built: readonly SolveNode[]): string[] {
  const plain = built.filter((node) => controlProps(node).themeTypeVariation === undefined);
  const types = new Set(plain.map(({ node }) => node.type));
  return [...types].flatMap((type) =>
    namedKeys(controlSolverRegistry.textureSlots(type)?.(parseBareNode(type), EVERY_ICON)).map(
      (name) => `built:${type}:${name}`
    )
  );
}

describe('the owner of a built Control', () => {
  it.each(Object.keys(OWNERS))('%s asks for the size of each theme icon its Controls draw', (type) => {
    const parent = owner(type);
    const built = internalControlsOf(parent, nativeTheme(1)).flatMap(({ node }) => withDescendants(node));
    const requested = controlSolverRegistry.textureSlots(type)?.(parent.node, {}, () => EVERY_ICON);
    expect(namedKeys(requested)).toEqual(expect.arrayContaining(builtSlotKeys(built)));
  });
});
