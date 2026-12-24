import type { GlbPart, NodeHandle } from '@textscene/renderer';
import { isNodeHandle } from '@textscene/utils/treeNode';

/** The classes that have the eye (scene_tree_editor.cpp:608). */
export type VisibilityChain = 'Node3D' | 'CanvasItem' | 'CanvasLayer' | 'Window';

/** One row of the Scene dock, as the node handles answer it. */
export interface TreeRow {
  /** The node of the row. For a part of a glTF, which is no node, the node that holds the part. */
  readonly node: NodeHandle;
  /** The live path the selection names: `Main/Player`. */
  readonly nodePath: string;
  /** The live path of the row: `nodePath`, or the path of a part below it. */
  readonly path: string;
  /** The live path of each ancestor row, root first. */
  readonly ancestorPaths: readonly string[];
  readonly name: string;
  readonly type: string;
  readonly chain: VisibilityChain | null;
  readonly isViewport: boolean;
  /** The scene an instance below the root opens, else empty: Godot's "Open in Editor" row. */
  readonly sceneFilePath: string;
  readonly children: readonly TreeRow[];
}

const CHAINS: readonly VisibilityChain[] = ['Node3D', 'CanvasItem', 'CanvasLayer', 'Window'];

/** The scene's root node is the root window's child, so its live path is its name. */
function treeRowsOf(root: NodeHandle): Promise<TreeRow> {
  return rowOf({ root, editableOwners: new Map(), classes: new Map() }, root, [], root.name);
}

/** The dock's rows from the scene's root node, or why they did not read while the nodes stay in the tree. */
export type TreeRead = { readonly root: TreeRow } | { readonly failure: string };

/** A read that fails over freed nodes rejects, as the next text reads its own rows. */
export function treeReadOf(root: NodeHandle): Promise<TreeRead> {
  return treeRowsOf(root).then(
    (row) => ({ root: row }),
    (error: unknown) => {
      if (!root.isInsideTree()) throw error;
      return { failure: String(error) };
    }
  );
}

/** Every row below and including `row`, in the dock's pre-order. */
export function rowsOf(row: TreeRow | null): TreeRow[] {
  return row ? [row, ...row.children.flatMap(rowsOf)] : [];
}

/** One walk: the scene root, and the answers it asked once, as siblings share an owner and a class. */
interface RowWalk {
  readonly root: NodeHandle;
  /** `is_editable_instance` of each owner. */
  readonly editableOwners: Map<NodeHandle, Promise<boolean>>;
  /** The `is_class` answers of each class, which name only the class (object.cpp:2220-2227). */
  readonly classes: Map<string, Promise<ClassAnswers>>;
}

interface ClassAnswers {
  readonly chain: VisibilityChain | null;
  readonly isViewport: boolean;
}

async function rowOf(
  walk: RowWalk,
  node: NodeHandle,
  ancestorPaths: readonly string[],
  path: string
): Promise<TreeRow> {
  const [{ chain, isViewport }, sceneFilePath, children] = await Promise.all([
    classAnswersOf(walk, node),
    node === walk.root ? '' : node.get('scene_file_path'),
    listedChildrenOf(walk, node),
  ]);
  const opensScene = typeof sceneFilePath === 'string' && sceneFilePath !== '';
  const parts = opensScene && !(await isEditable(walk, node)) ? [] : node.getGlbParts();
  const childAncestorPaths = [...ancestorPaths, path];
  const nodeRows = await Promise.all(
    children.map((child) => rowOf(walk, child, childAncestorPaths, `${path}/${child.name}`))
  );
  const holder = { node, nodePath: path };
  return {
    ...holder,
    path,
    ancestorPaths,
    name: node.name,
    type: node.type,
    chain,
    isViewport,
    sceneFilePath: opensScene ? sceneFilePath : '',
    children: [...nodeRows, ...partRowsOf(holder, parts, childAncestorPaths)],
  };
}

/** The rows of `parts`, which `holder` holds. A part has no property, so its row has no eye. */
function partRowsOf(
  holder: Pick<TreeRow, 'node' | 'nodePath'>,
  parts: readonly GlbPart[],
  ancestorPaths: readonly string[]
): TreeRow[] {
  return parts.map(({ name, type, parts: below }) => {
    const path = `${ancestorPaths.at(-1)}/${name}`;
    return {
      ...holder,
      path,
      ancestorPaths,
      name,
      type,
      chain: null,
      isViewport: false,
      sceneFilePath: '',
      children: partRowsOf(holder, below, [...ancestorPaths, path]),
    };
  });
}

function classAnswersOf(walk: RowWalk, node: NodeHandle): Promise<ClassAnswers> {
  let answers = walk.classes.get(node.type);
  if (!answers) {
    answers = Promise.all([...CHAINS, 'Viewport'].map((name) => node.call('is_class', name))).then(
      (isClass) => ({ chain: CHAINS[isClass.indexOf(true)] ?? null, isViewport: isClass.at(-1) === true })
    );
    walk.classes.set(node.type, answers);
  }
  return answers;
}

async function listedChildrenOf(walk: RowWalk, node: NodeHandle): Promise<readonly NodeHandle[]> {
  const children = node.getChildren();
  const listed = await Promise.all(children.map((child) => isListed(walk, child)));
  return children.filter((_, index) => listed[index]);
}

// scene_tree_editor.cpp:283-290: an owned node of the scene, or a node of an editable instance.
async function isListed(walk: RowWalk, node: NodeHandle): Promise<boolean> {
  const owner = await node.call('get_owner');
  if (owner === walk.root) return true;
  return isNodeHandle(owner) && isEditable(walk, owner);
}

function isEditable(walk: RowWalk, owner: NodeHandle): Promise<boolean> {
  let editable = walk.editableOwners.get(owner);
  if (!editable) {
    editable = walk.root.call('is_editable_instance', owner).then((answer) => answer === true);
    walk.editableOwners.set(owner, editable);
  }
  return editable;
}
