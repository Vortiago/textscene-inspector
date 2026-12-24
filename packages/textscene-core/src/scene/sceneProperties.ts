import type { ParsedScene, SceneGraph } from '../core/SceneGraph.js';
import type { TscnExternalResource } from '../parser/types.js';
import { classExists, descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import { findClassProperty } from '../godot/classdb/classProperty.js';
import { findDerivedProperty } from '../godot/classdb/nodeDefault.js';
import { INSTANCE_SHADER_PREFIX } from '../godot/scene/instanceShaderParameters.js';
import { varToStr } from '../godot/variant/varToStr.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import { VARIANT_TYPE as T } from '../godot/variant/variantType.js';
import type { ResourceReference, VariantValue } from '../godot/variant/variantValue.js';
import { strToVar } from '../godot/variant/strToVar.js';
import * as logger from '@textscene/utils/logger';
import { writtenSceneGraph } from './writtenScene.js';
import type { PropertyAccess } from './loadPropertyAccess.js';
import type { StoredTexts } from './propertyAccess.js';
import { parseSubResourcePath, subResourcePath } from '../resources/subResourcePath.js';
import type { DerivedProperties, NodeReader, NodeReads, StoredValue } from './derived/derivedProperty.js';
import type { ListedReads } from './listed/listedProperties.js';
import type { ContainerVisibility, SceneTreeNode } from './sceneRuntime.js';
import { WriteStore, type SceneWrites, type WrittenProperties } from './sceneWrites.js';
import { sceneValueOf, valueOfSceneValue, type SceneValue } from './variant.js';
import { parentPathOf } from '../utils/nodePath.js';

/** The id prefix of a file `scene.load` gave, which no Godot-written id starts with. */
const LOADED_ID_PREFIX = 'textscene_load_';

function changesTransform(property: string): boolean {
  if (property === 'transform') return true;
  const derived = findDerivedProperty('Node3D', property);
  return derived?.declaredBy === 'Node3D' && derived.hasSetter;
}

/** Node3D's derived setters write the `transform` that places a child brush (csg_shape.cpp:478). */
function placesChildBrush(property: string): boolean {
  return property === 'visible' || property === 'operation' || changesTransform(property);
}

function movesRelay(node: SceneTreeNode, property: string): boolean {
  if (node.type === 'RemoteTransform3D') {
    if (property === 'remote_path' || property === 'use_global_coordinates' || property.startsWith('update_'))
      return true;
  } else if (!node.childNames.length || !descendsFromClass(node.type, 'Node3D')) return false;
  return property === 'top_level' || changesTransform(property);
}

function changesMaterials(type: string, property: string): boolean {
  if (descendsFromClass(type, 'CSGShape3D')) {
    if (placesChildBrush(property)) return true;
    // Resizing a primitive can remove a surface just as moving it can.
    const owner = findClassProperty(type, property)?.declaredBy;
    if (owner && descendsFromClass(owner, 'CSGPrimitive3D')) return true;
  }
  if (property === 'material') return descendsFromClass(type, 'CanvasItem');
  if (property === 'use_parent_material') return descendsFromClass(type, 'CanvasItem');
  // Sprite3D drops its geometry base when it loses its texture (sprite_3d.cpp:794-800).
  if (property === 'texture') return descendsFromClass(type, 'Sprite3D');
  if (
    property === 'mesh' ||
    property === 'multimesh' ||
    property === 'material_overlay' ||
    property === 'material_override' ||
    property === 'draw_passes' ||
    property.startsWith('draw_pass_')
  )
    return descendsFromClass(type, 'GeometryInstance3D');
  return false;
}

interface PreviousDefaults {
  path: string;
  node: SceneTreeNode;
  values: ReadonlyMap<string, VariantValue>;
  inheriting?: readonly string[];
}

interface RetainedDefaults {
  values: ReadonlyMap<string, VariantValue>;
  /** A parent material assignment only queues that item for refresh (renderer_canvas_cull.cpp:1934-1949). */
  inherited: boolean;
}

/** The inputs and result of the most recent write replay. */
interface WrittenGraph {
  readonly parsed: SceneGraph;
  readonly writes: SceneWrites;
  readonly resources: readonly TscnExternalResource[];
  readonly result: SceneGraph;
}

/** The host's reads and writes of the properties of the scene's nodes, by live path. */
export class SceneProperties {
  private readonly store = new WriteStore();
  // Invalidating an instance slot leaves its last default available (instance_uniforms.cpp:182-186).
  private readonly instanceDefaults = new Map<string, RetainedDefaults>();
  private written: WrittenGraph | null = null;
  /** Written only by `derivedAt`, keyed by live path with its class, since a load can seat another class. */
  private readonly derived = new Map<string, { type: string; properties: DerivedProperties | null }>();
  /** Written only by `keepMesh` and `clear`: by live path, each mesh a write set, the last one last. */
  private readonly writtenMeshes = new Map<string, Set<string>>();
  /** Written only by `unknownProperty`: each name warned of, once for the scene's life. */
  private readonly warned = new Set<string>();
  /** Written only by `resourceText`: the files a write names, by path. */
  private readonly loaded = new Map<string, TscnExternalResource>();
  /** Written only by `resourceText` and `clear`: `loaded` as the written graph adds it. */
  private loadedList: readonly TscnExternalResource[] = [];

  constructor(
    private readonly rootScenePath: string,
    private readonly rootScene: () => ParsedScene | undefined,
    private readonly treeNode: (livePath: string) => SceneTreeNode | null,
    /** The node in the written scene's tree, where a container's sort and a live pass read the writes. */
    private readonly writtenTreeNode: (livePath: string) => SceneTreeNode | null,
    /** The resource a path names, as a class's `_get` loads it. */
    private readonly resource: ListedReads['resource']
  ) {}

  writes(): SceneWrites {
    return this.store.current();
  }

  writtenGraph(parsed: SceneGraph): SceneGraph {
    const writes = this.writes();
    const resources = this.loadedList;
    const last = this.written;
    if (last?.parsed === parsed && last.writes === writes && last.resources === resources) return last.result;
    const result = writtenSceneGraph(parsed, writes, resources);
    this.written = { parsed, writes, resources, result };
    return result;
  }

  clear(): void {
    this.written = null;
    this.store.clear();
    this.instanceDefaults.clear();
    this.derived.clear();
    this.writtenMeshes.clear();
    this.loaded.clear();
    this.loadedList = [];
  }

  async get(
    access: PropertyAccess,
    livePath: string,
    node: SceneTreeNode,
    property: string
  ): Promise<SceneValue | null> {
    const derived = this.derivedAt(access, livePath, node);
    const reads = this.readsAt(access, livePath, node);
    const outcome = await access.resolveGet(node, property, derived, reads, {
      fileValue: this.fileValueOf(access, node),
      writtenMeshes: [...(this.writtenMeshes.get(livePath) ?? [])],
      resource: this.resource,
      instanceShaderDefault: this.writes().size
        ? (name) => this.writtenDefault(livePath, node, name)
        : node.instanceShaderDefault,
    });
    if (outcome.kind === 'unknown') return this.unknownProperty(node, property, null);
    if (outcome.kind === 'refused') return null;
    if (outcome.kind === 'unported') throw unportedProperty(property, outcome.declaredBy);
    return sceneValueOf(this.sortedValue(livePath, property) ?? outcome.value);
  }

  /** A just-written material can be ahead of the draw that still holds the old declarations. */
  private async writtenDefault(livePath: string, node: SceneTreeNode, name: string) {
    // A contribution can change a root surface with no write on the root itself.
    const prior = this.instanceDefaults.get(livePath);
    if (prior?.inherited) return prior.values.get(name);
    const current = this.writtenTreeNode(livePath) ?? node;
    if (prior) return (await current.instanceShaderDefaults(name)).get(name) ?? prior.values.get(name);
    const written = this.writes().get(livePath);
    for (const property in written) {
      if (changesMaterials(current.type, property))
        return (await current.instanceShaderDefaults(name)).get(name);
    }
    return current.instanceShaderDefault(name);
  }

  /** instance_uniforms.cpp:151-169 */
  beforeMaterialWrite(
    livePath: string,
    node: SceneTreeNode,
    property: string,
    value: SceneValue
  ): Promise<PreviousDefaults[]> | undefined {
    if (property.startsWith(INSTANCE_SHADER_PREFIX)) return;
    // Reparenting leaves the item's slots alone (renderer_canvas_cull.cpp:620).
    const reparent =
      property === 'top_level' &&
      descendsFromClass(node.type, 'CanvasItem') &&
      boolSlotValue(
        this.writes().get(livePath)?.use_parent_material ?? node.rawProperties.use_parent_material
      ) === true;
    const direct = reparent || changesMaterials(node.type, property);
    const targets = movesRelay(node, property)
      ? node.remoteTargets(
          this.writes(),
          property === 'remote_path' ? varToStr(valueOfSceneValue(value)) : undefined
        )
      : undefined;
    if (!direct && !targets?.length) return;
    const roots = new Map<string, SceneTreeNode>();
    if (direct) this.addMaterialOwner(roots, livePath, node, property);
    for (const path of targets ?? []) {
      const target = this.treeNode(path);
      if (target && descendsFromClass(target.type, 'CSGShape3D'))
        this.addMaterialOwner(roots, path, target, 'transform');
    }
    if (!roots.size) return;
    return Promise.all(
      Array.from(roots, async ([path, owner]) => {
        const previous = this.writes().size ? (this.writtenTreeNode(path) ?? owner) : owner;
        const [values, inheriting] = await Promise.all([
          previous.instanceShaderDefaults(),
          descendsFromClass(owner.type, 'CanvasItem') && previous.childNames.length
            ? previous.inheritingCanvasItems()
            : undefined,
        ]);
        return { path, node: owner, values, inheriting };
      })
    );
  }

  /** A child hands its brush to the first CSG root (csg_shape.cpp:852-858). */
  private addMaterialOwner(
    roots: Map<string, SceneTreeNode>,
    livePath: string,
    node: SceneTreeNode,
    property: string
  ): void {
    let path = livePath;
    if (descendsFromClass(node.type, 'CSGShape3D')) {
      for (let up = parentPathOf(path); up !== null; up = parentPathOf(up)) {
        const parent = this.treeNode(up);
        if (!parent || !descendsFromClass(parent.type, 'CSGShape3D')) break;
        path = up;
        node = parent;
      }
      if (path === livePath && placesChildBrush(property)) return;
    }
    roots.set(path, node);
  }

  /** Whether Godot reports the write valid. A write it drops leaves the writes as they were. */
  set(
    access: PropertyAccess,
    livePath: string,
    node: SceneTreeNode,
    property: string,
    value: SceneValue,
    snapshots?: readonly PreviousDefaults[]
  ): boolean {
    const variant = valueOfSceneValue(value);
    const derived = this.derivedAt(access, livePath, node);
    const reads = this.readsAt(access, livePath, node);
    const outcome = access.resolveSet(node, property, variant, derived, reads);
    if (outcome.kind === 'unknown') return this.unknownProperty(node, property, false);
    if (outcome.kind === 'unported') throw unportedProperty(property, outcome.declaredBy);
    if (outcome.kind === 'dropped') return false;
    const held = this.containerHold(livePath, property);
    const ownVisible = outcome.writes.find(([stored]) => stored === 'visible')?.[1];
    if (held && ownVisible?.type === T.BOOL) return this.writeContainer(held, ownVisible.value);
    // A setter that refuses the value writes nothing, so the writes and their views stay as they were.
    if (outcome.writes.length === 0) return outcome.isValid;
    // Nil resets an inherited item to its own last default (canvas_item.cpp:1221-1225).
    const retained = this.instanceDefaults.get(livePath);
    const texts = outcome.writes.map(([stored, written]) => {
      const old =
        retained?.inherited && written.type === T.NIL && stored.startsWith(INSTANCE_SHADER_PREFIX)
          ? retained.values.get(stored.slice(INSTANCE_SHADER_PREFIX.length))
          : undefined;
      return [stored, this.textOf(old ?? written)] as const;
    });
    let related: Map<string, WrittenProperties> | undefined;
    if (snapshots) {
      related = new Map();
      for (const previous of snapshots) {
        const { path, node: owner, values, inheriting } = previous;
        const keep = this.keepDefaults(
          access,
          path,
          owner,
          values,
          path === livePath && property === 'top_level'
        );
        if (path === livePath) texts.push(...keep);
        else if (keep.length) related.set(path, keep);
        if (inheriting) {
          for (const childPath of inheriting) {
            if (this.instanceDefaults.get(childPath)?.inherited) continue;
            const child = this.treeNode(childPath);
            if (!child) continue;
            const childValues = this.keepDefaults(access, childPath, child, values, true);
            if (childValues.length) related.set(childPath, childValues);
          }
        }
      }
    }
    this.store.write('host', livePath, texts, related);
    this.keepMesh(livePath, outcome.writes.find(([stored]) => stored === 'mesh')?.[1]);
    // A derived setter keeps its own cache: only a write of the stored property itself resets it.
    if (outcome.writes.some(([stored]) => stored === property)) derived?.storedWritten?.(property);
    return outcome.isValid;
  }

  /** A null mesh leaves the surface overrides as they are, so it is no mesh to keep. */
  private keepMesh(livePath: string, mesh: VariantValue | undefined): void {
    if (mesh?.type !== T.OBJECT || !mesh.resource) return;
    const meshes = this.writtenMeshes.get(livePath) ?? new Set();
    meshes.delete(mesh.resource.path);
    this.writtenMeshes.set(livePath, meshes.add(mesh.resource.path));
  }

  /** Each instance keeps its own overrides. Unchanged siblings share the previous declaration table. */
  private keepDefaults(
    access: PropertyAccess,
    path: string,
    node: SceneTreeNode,
    values: ReadonlyMap<string, VariantValue>,
    inherited: boolean
  ): WrittenProperties {
    const prior = this.instanceDefaults.get(path);
    if (prior?.inherited && inherited) return [];
    const defaults = prior?.inherited ? prior.values : prior ? new Map([...prior.values, ...values]) : values;
    this.instanceDefaults.set(path, { values: defaults, inherited });
    const keep: [string, string][] = [];
    if (!defaults.size) return keep;
    const stored = this.stored(access, path, node);
    for (const [name, value] of defaults) {
      const key = INSTANCE_SHADER_PREFIX + name;
      if (stored(key).type === T.NIL) keep.push([key, this.textOf(value)]);
    }
    return keep;
  }

  /** The value a container's sort resolves, over the stored one: a page's `visible`, a `current_tab`. */
  private sortedValue(livePath: string, property: string): VariantValue | undefined {
    const node = this.writtenTreeNode(livePath);
    const held = property === 'visible' ? node?.containerVisibility : null;
    return held ? { type: T.BOOL, value: held.visible } : node?.sortedProperty(property);
  }

  /** The container's hold on the node's `visible`, which its sort writes over the node's own. */
  private containerHold(livePath: string, property: string): ContainerVisibility | null {
    return property === 'visible' ? (this.writtenTreeNode(livePath)?.containerVisibility ?? null) : null;
  }

  /** The child's write queues the sort, which writes the child's value back (`container.cpp:33-36`). */
  private writeContainer(held: ContainerVisibility, visible: boolean): boolean {
    const writes = held.writesFor(visible);
    if (writes.length > 0) {
      this.store.write(
        'host',
        held.containerPath,
        writes.map(([stored, value]) => [stored, this.textOf(value)] as const)
      );
    }
    return true;
  }

  private derivedAt(access: PropertyAccess, livePath: string, node: SceneTreeNode): DerivedProperties | null {
    const cached = this.derived.get(livePath);
    if (cached?.type === node.type) return cached.properties;
    const properties = access.derivedPropertiesOf(node.type);
    this.derived.set(livePath, { type: node.type, properties });
    return properties;
  }

  private readsAt(access: PropertyAccess, livePath: string, node: SceneTreeNode): NodeReads {
    return {
      stored: this.stored(access, livePath, node),
      parent: () => this.parentReader(access, livePath),
    };
  }

  /** The node above `livePath`, or null above the scene's root node. */
  private parentReader(access: PropertyAccess, livePath: string): NodeReader | null {
    const slash = livePath.lastIndexOf('/');
    if (slash < 0) return null;
    const parentPath = livePath.slice(0, slash);
    const parent = this.treeNode(parentPath);
    return parent && this.readerAt(access, parentPath, parent);
  }

  /** A node's ClassDB and derived properties as `get` answers them, undefined for any other name. */
  private readerAt(access: PropertyAccess, livePath: string, node: SceneTreeNode): NodeReader {
    return {
      type: node.type,
      get: (property) => {
        const derived = this.derivedAt(access, livePath, node);
        const reads = this.readsAt(access, livePath, node);
        const outcome = access.resolveClassGet(node, property, derived, reads);
        return outcome.kind === 'value' ? outcome.value : undefined;
      },
      parent: () => this.parentReader(access, livePath),
    };
  }

  /** The host's and the animated writes at `livePath`, in the order their setters ran. */
  writtenTexts(livePath: string): readonly (readonly [property: string, value: VariantValue])[] {
    const reading = { classExists, resourceOf: this.rootResourceOf.bind(this) };
    return Object.entries(this.writes().get(livePath) ?? {}).map(
      ([property, text]) => [property, strToVar(text, reading)] as const
    );
  }

  private stored(access: PropertyAccess, livePath: string, node: SceneTreeNode): StoredValue {
    return access.storedValueOf({
      ...this.readingsOf(node),
      written: this.writes().get(livePath) ?? {},
      placedProperty: (property) => this.writtenTreeNode(livePath)?.placedProperty(property),
    });
  }

  /** The values of the files, with no write and no live pass over them. */
  private fileValueOf(access: PropertyAccess, node: SceneTreeNode): StoredValue {
    return access.storedValueOf({
      ...this.readingsOf(node),
      written: {},
      placedProperty: () => undefined,
    });
  }

  private readingsOf(node: SceneTreeNode): Pick<StoredTexts, 'node' | 'nodeReading' | 'writtenReading'> {
    return {
      node,
      nodeReading: { classExists, resourceOf: (kind, id) => node.resourceOf(kind, id) },
      writtenReading: { classExists, resourceOf: (kind, id) => this.rootResourceOf(kind, id) },
    };
  }

  /** `Object::set` of an unknown name reports it invalid and changes nothing; the scene warns once a name. */
  private unknownProperty<T>(node: SceneTreeNode, property: string, answer: T): T {
    if (!this.warned.has(property)) {
      this.warned.add(property);
      logger.warn(`expected a property of ${node.type}, got "${property}": the class has no such property`);
    }
    return answer;
  }

  /** The resource an id of the host's writes names: a file `scene.load` gave, else one of the root scene. */
  private rootResourceOf(kind: 'ExtResource' | 'SubResource', id: string): ResourceReference | null {
    if (kind === 'SubResource') return { path: subResourcePath(this.rootScenePath, id) };
    const ext =
      [...this.loaded.values()].find((loaded) => loaded.id === id) ??
      this.rootScene()?.externalResources.find((resource) => resource.id === id);
    return ext ? { path: ext.path } : null;
  }

  private textOf(value: VariantValue): string {
    if (value.type !== T.OBJECT || !value.resource) return varToStr(value);
    return this.resourceText(value.resource, value.className);
  }

  /** A resource as an id of the root scene, which the parser of the written heading reads. */
  private resourceText({ path }: ResourceReference, className: string | undefined): string {
    const { filePath, subResourceId } = parseSubResourcePath(path);
    if (subResourceId !== undefined) {
      if (filePath === this.rootScenePath) return `SubResource("${subResourceId}")`;
      throw new Error(
        `expected a resource of ${this.rootScenePath} or a file, got ${path}: a write of another scene's sub-resource is not in this release`
      );
    }
    let ext = this.loaded.get(path);
    if (!ext) {
      ext = { id: `${LOADED_ID_PREFIX}${this.loaded.size + 1}`, path, type: className ?? 'Resource' };
      this.loaded.set(path, ext);
      this.loadedList = [...this.loaded.values()];
    }
    return `ExtResource("${ext.id}")`;
  }
}

function unportedProperty(property: string, declaredBy: string): Error {
  return new Error(
    `expected a ported property, got "${property}" of ${declaredBy}: this release has no port of its setter or getter, or of a value it reads up the tree`
  );
}
