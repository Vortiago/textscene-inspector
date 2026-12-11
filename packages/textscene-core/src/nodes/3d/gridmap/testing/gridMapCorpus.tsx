/**
 * A GridMap over an in-memory MeshLibrary corpus: one item whose mesh is a
 * quad `.tres` of one or two surfaces, rendered until the chained loads settle.
 */
import type { ComponentType, ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnExternalResource, TscnNode } from '../../../../parser/types';
import { parseGridMap } from '../parser';
import { GridMap } from '../Component';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { loaderServing } from '../../../../resources/testing/servingResourceLoader';
import { instanceAs } from '../../testing/reactThreeTestInstance';
import { instanceMatrices } from '../../../../r3f/meshes/sharedInstances';
import { isInstancedMesh } from '../../../../r3f/testing/threeNarrow';
import { settleLoads } from '../../../../r3f/testing/settleLoads';
import { settleFontWork } from '../../../../r3f/testing/settleFontWork';
import { createPendingProbe } from '../../../../resources/testing/pendingProbe';
import { wallQuadSurfaces, type SurfaceKeys } from '../../../../resources/testing/arrayMeshSurfaces';

const LIBRARY_PATH = 'res://stage/tiles.tres';
const TILE_MESH_PATH = 'res://stage/meshes/tile.tres';

/** A library whose item 0 is the tile mesh, plus any further `item/0/…` lines. */
function meshLibrary(itemLines: string): string {
  return `[gd_resource type="MeshLibrary" format=3]

[ext_resource type="ArrayMesh" path="${TILE_MESH_PATH}" id="1_tile"]

[resource]
item/0/name = "Tile"
item/0/mesh = ExtResource("1_tile")
${itemLines}
`;
}

/**
 * The wall quad as the tile mesh: a `tile` surface, plus a `second` surface when
 * `secondMaterialLines` is not null. `subResources` goes before their materials, for a
 * material that names them.
 */
function tileMesh({
  materialLines,
  secondMaterialLines,
  subResources,
  meshLines,
}: Required<
  Pick<GridMapCorpus, 'materialLines' | 'secondMaterialLines' | 'subResources' | 'meshLines'>
>): string {
  const surfaces = [
    tileSurface('tile', materialLines),
    ...(secondMaterialLines === null ? [] : [tileSurface('second', secondMaterialLines)]),
  ];
  return `[gd_resource type="ArrayMesh" format=4]

${subResources}${surfaces.map((s) => s.materialText).join('')}[resource]
_surfaces = ${wallQuadSurfaces(...surfaces.map((s) => s.keys))}
blend_shape_mode = 0
${meshLines}
`;
}

/**
 * One surface called `name`. It declares a `[sub_resource]` StandardMaterial3D with `materialLines`
 * as its body, or no `"material"` key when that is null.
 */
function tileSurface(
  name: string,
  materialLines: string | null
): { materialText: string; keys: SurfaceKeys } {
  if (materialLines === null) return { materialText: '', keys: { material: null, name } };
  const id = `StandardMaterial3D_${name}`;
  return {
    materialText: `[sub_resource type="StandardMaterial3D" id="${id}"]\n${materialLines}\n\n`,
    keys: { material: `SubResource("${id}")`, name },
  };
}

export interface GridMapCorpus {
  /** The whole library `.tres`, in place of the one whose item 0 is the tile mesh. */
  library?: string;
  /** Further files the loader serves, by path. */
  files?: Record<string, string>;
  /** Extra lines for the library's `[resource]`, such as `item/0/mesh_cast_shadow`. */
  itemLines?: string;
  /** Extra lines for the tile mesh's `[resource]`, such as `resource_local_to_scene`. */
  meshLines?: string;
  /** The tile material's body, or null for a surface with no material. */
  materialLines?: string | null;
  /** The body of a second surface's material, or null for a one-surface tile. */
  secondMaterialLines?: string | null;
  /** The body of the `cells` PackedInt32Array: three ints per cell. */
  cells?: string;
  /** Further GridMap properties, such as `cell_scale`. */
  gridMapProperties?: Record<string, string>;
  /** `[sub_resource]` blocks the material names, such as a texture, written before it. */
  subResources?: string;
  /** Wraps the GridMap inside the providers, such as a tiled-upload queue. */
  wrapper?: ComponentType<{ children: ReactNode }>;
  /** The load that never settles, to hold the GridMap mid-load. */
  held?: 'library' | 'tile';
}

/** A mounted GridMap, for a test that changes something after the loads settle. */
export interface MountedGridMap {
  /** Every mesh the GridMap mounts now, with world matrices brought up to date. */
  tiles(): THREE.Mesh[];
  /** Every THREE.Points the GridMap mounts now, with world matrices brought up to date. */
  points(): THREE.Points[];
  /** Every THREE.LineSegments the GridMap mounts now, with world matrices brought up to date. */
  lines(): THREE.LineSegments[];
}

const EXT: TscnExternalResource[] = [{ id: '1_lib', path: LIBRARY_PATH, type: 'MeshLibrary' }];

function gridMapNode(cells: string, gridMapProperties: Record<string, string>): TscnNode {
  return {
    rawProperties: {},
    name: 'MyGridMap',
    type: 'GridMap',
    children: [],
    properties: parseGridMap(
      { type: 'node', attributes: { type: 'GridMap', name: 'MyGridMap' } },
      {
        mesh_library: 'ExtResource("1_lib")',
        data: `{"cells": PackedInt32Array(${cells})}`,
        ...gridMapProperties,
      }
    ),
  };
}

const HELD_PATHS = { library: LIBRARY_PATH, tile: TILE_MESH_PATH };

/**
 * Mounts the GridMap and waits until the library, the tile and its material resolve, or the held
 * load stops them.
 */
export async function mountGridMap({
  library,
  files = {},
  itemLines = '',
  materialLines = null,
  secondMaterialLines = null,
  meshLines = '',
  cells = '0, 0, 0',
  gridMapProperties = {},
  subResources = '',
  wrapper: Wrapper,
  held,
}: GridMapCorpus = {}): Promise<MountedGridMap> {
  const loader = loaderServing(
    {
      [LIBRARY_PATH]: library ?? meshLibrary(itemLines),
      [TILE_MESH_PATH]: tileMesh({ materialLines, secondMaterialLines, subResources, meshLines }),
      ...files,
    },
    held ? [HELD_PATHS[held]] : []
  );

  const gridMap = <GridMap node={gridMapNode(cells, gridMapProperties)} />;
  const { Probe, work } = createPendingProbe();
  const tree = (
    <ResourceLoaderProvider loader={loader}>
      <Probe />
      <SceneResourcesProvider internalResources={[]} externalResources={EXT}>
        {Wrapper ? <Wrapper>{gridMap}</Wrapper> : gridMap}
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree);
  // Three chained loads: library .tres → tile .tres → the tile's material, then the translator import.
  for (let i = 0; i < 12; i++) {
    await new Promise<void>((r) => setTimeout(r, 20));
    await settleLoads();
    // A font decode outlasts every pass on a loaded runner, so each pass waits for the fonts it started.
    await settleFontWork(work().fonts);
    await renderer.update(tree);
  }
  // No frame has run, so the world matrices are brought up to date from the root.
  const drawn = <T extends THREE.Object3D>(type: 'Mesh' | 'Points' | 'LineSegments'): T[] => {
    const objects = renderer.scene.findAllByType(type).map((m) => instanceAs<T>(m));
    let root: THREE.Object3D | undefined = objects[0];
    while (root?.parent) root = root.parent;
    root?.updateMatrixWorld(true);
    return objects;
  };
  return {
    tiles: () => drawn<THREE.Mesh>('Mesh'),
    points: () => drawn<THREE.Points>('Points'),
    lines: () => drawn<THREE.LineSegments>('LineSegments'),
  };
}

/** Every mesh the GridMap mounts once its loads resolve, or once the held load stops them. */
export async function renderGridMapTiles(corpus: GridMapCorpus = {}): Promise<THREE.Mesh[]> {
  return (await mountGridMap(corpus)).tiles();
}

/** Whether `tile` draws at every cell: an InstancedMesh, or a mesh over instanced geometry. */
function isBatch(tile: THREE.Mesh): boolean {
  return (
    isInstancedMesh(tile) ||
    (tile.geometry as Partial<THREE.InstancedBufferGeometry>).isInstancedBufferGeometry === true
  );
}

/** The matrix of each cell a batch draws at. */
export function cellMatrices(tile: THREE.Mesh): THREE.Matrix4[] {
  if (isInstancedMesh(tile)) {
    return Array.from({ length: tile.count }, (_, cell) => {
      const matrix = new THREE.Matrix4();
      tile.getMatrixAt(cell, matrix);
      return matrix;
    });
  }
  const geometry = tile.geometry as THREE.InstancedBufferGeometry;
  return Array.from({ length: geometry.instanceCount }, (_, cell) =>
    new THREE.Matrix4().fromArray(instanceMatrices(geometry).array, cell * 16)
  );
}

/** Every batch the GridMap draws its cells in: one for each part, and one for each chain link. */
export async function renderInstancedTiles(corpus: GridMapCorpus = {}): Promise<THREE.Mesh[]> {
  return (await renderGridMapTiles(corpus)).filter(isBatch);
}

/** The one batch an item with no chain draws its cells in, or a thrown error. */
export async function renderInstancedTile(corpus: GridMapCorpus = {}): Promise<THREE.Mesh> {
  const instanced = await renderInstancedTiles(corpus);
  if (instanced.length !== 1) {
    throw new Error(`expected one instanced tile batch, got ${instanced.length}`);
  }
  return instanced[0]!;
}

/** The materials a tile draws: three skips a draw group whose material is invisible. */
export function drawnMaterials(tile: THREE.Mesh): THREE.Material[] {
  const materials = Array.isArray(tile.material) ? tile.material : [tile.material];
  return materials.filter((m) => m.visible);
}
