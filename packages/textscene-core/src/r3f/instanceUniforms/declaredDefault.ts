import { descendsFromClass } from '../../godot/classdb/classBaseTypes.js';
import { hasGeometryBase } from '../../godot/scene/geometryBase.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';
import { parseSurfaceMaterialOverrides } from '../../nodes/3d/meshinstance3d/parser.js';
import type { GPUParticles3DProperties } from '../../nodes/3d/particles/gpuparticles3d/types.js';
import type { ProjectSettings } from '../../parser/projectSettingsParser.js';
import { memoisedImport } from '../../resources/memoisedImport.js';
import { CANVAS_ITEM_MATERIAL } from '../../resources/materials/canvasitemmaterial/kind.js';
import { MATERIAL } from '../../resources/materials/material/kind.js';
import type { Material } from '../../resources/materials/material/types.js';
import { mayDecompress, mayIncludeFile } from '../../resources/materials/shadermaterial/shaderCode.js';
import { readShaderIncludes } from '../../resources/materials/shadermaterial/shaderIncludes.js';
import type { ShaderText } from '../../resources/materials/shadermaterial/types.js';
import { SURFACE_MATERIALS } from '../../resources/meshes/surfaceMaterials.js';
import {
  nodeReference,
  referenceKey,
  settledRead,
  type ResourceSnapshot,
  type ScopedReference,
} from '../../resources/reading/index.js';
import type { ResourceLoader } from '../../resources/ResourceLoader.js';
import { parsedShader } from '../../shaders/language/parseShader.js';
import { ShadingLanguageError } from '../../shaders/language/shadingLanguageError.js';
import type { RenderingMethod } from '../../shaders/preprocessor/renderingMethod.js';
import { instanceUniformDefault } from '../../shaders/uniforms/instanceUniforms.js';
import { canvasItemFieldsOf, inheritsCanvasMaterial } from '../canvasItemPass/canvasItemFields.js';
import type { LiveLink, LiveStep, LiveTree } from '../liveSceneTree.js';
import { importedSurfacesOf } from '../importedSurfaces.js';
import { settledMaterialChildren } from '../sceneInstances.js';
import { liveNodePatches } from '../liveNodePatches.js';
import { liveScenePassResults } from '../liveScenePass.js';
import { loadShaderDecoders } from '../shaderDecoders.js';
import { instanceDefaultValue } from './drawnDefaults.js';

const loadCsgMaterials = memoisedImport(() => import('../csg/instanceMaterials.js'));

interface DeclarationScene {
  readonly loader: ResourceLoader;
  readonly method: RenderingMethod;
  readonly settings: ProjectSettings | null;
}

/** renderer_canvas_cull.cpp:2526-2546 */
function canvasMaterial(step: LiveStep, ancestors: readonly LiveLink[]): ScopedReference {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const parent = ancestors[i]!.step;
    if (!inheritsCanvasMaterial(step.node) || !canvasItemFieldsOf(parent.node)) break;
    step = parent;
  }
  return nodeReference(step.node.rawProperties['material'], step.scope);
}

/** `drawn` holds the material of each surface of an imported mesh or of combined CSG brushes, else null. */
// renderer_scene_cull.cpp:4064-4182
function* geometryMaterials(
  snapshot: ResourceSnapshot,
  step: LiveStep,
  parentType: string | null,
  drawn: readonly ScopedReference[] | null
) {
  const { node, scope } = step;
  const { type, rawProperties: raw } = node;
  if (!drawn && !hasGeometryBase(type, raw, parentType)) return;
  const meshInstance = descendsFromClass(type, 'MeshInstance3D');
  const multi = descendsFromClass(type, 'MultiMeshInstance3D');
  const mesh = multi ? raw['multimesh'] : raw['mesh'];
  const surfaces = drawn ?? snapshot.read(nodeReference(mesh, scope), SURFACE_MATERIALS).value;
  if ((meshInstance || multi) && !surfaces) return;
  const override = nodeReference(raw['material_override'], scope);
  // A CSGMesh3D's material replaces each source surface's material (csg_shape.cpp:1167-1172).
  const csgMaterial =
    !drawn &&
    descendsFromClass(type, 'CSGShape3D') &&
    (!descendsFromClass(type, 'CSGMesh3D') || surfaces?.length)
      ? nodeReference(raw['material'], scope)
      : null;
  if (snapshot.read(override, MATERIAL).value) {
    yield override;
  } else if (csgMaterial && snapshot.read(csgMaterial, MATERIAL).value) {
    yield csgMaterial;
  } else if (surfaces) {
    const overrides = meshInstance ? parseSurfaceMaterialOverrides(raw) : undefined;
    for (const [index, material] of surfaces.entries()) {
      const slot = nodeReference(overrides?.get(index), scope);
      yield slot.ref && snapshot.read(slot, MATERIAL).value ? slot : material;
    }
  } else if (descendsFromClass(type, 'GPUParticles3D')) {
    for (const ref of (node.properties as GPUParticles3DProperties).drawPasses) {
      yield* snapshot.read(nodeReference(ref, scope), SURFACE_MATERIALS).value ?? [];
    }
  }
  yield nodeReference(raw['material_overlay'], scope);
}

function* shaders(
  snapshot: ResourceSnapshot,
  step: LiveStep,
  ancestors: readonly LiveLink[],
  drawn: readonly ScopedReference[] | null
) {
  if (descendsFromClass(step.node.type, 'CanvasItem')) {
    const shader = snapshot.read(canvasMaterial(step, ancestors), CANVAS_ITEM_MATERIAL).value?.shader;
    if (shader) yield shader;
    return;
  }
  const visited = new Set<string>();
  const parentType = ancestors.at(-1)?.step.node.type ?? null;
  for (const first of geometryMaterials(snapshot, step, parentType, drawn)) {
    let ref: ScopedReference | null = first;
    while (ref?.ref) {
      const key = referenceKey(ref);
      if (visited.has(key)) break;
      visited.add(key);
      const material: Material | null = snapshot.read(ref, MATERIAL).value;
      if (!material) break;
      if (material.form === 'spatial-shader') yield material.shader;
      ref = 'nextPass' in material ? material.nextPass : null;
    }
  }
}

async function readDeclarations(
  snapshot: ResourceSnapshot,
  shader: ShaderText,
  renderingMethod: RenderingMethod
) {
  const compressed = mayDecompress(shader.code);
  const base = { renderingMethod, decoders: compressed ? await loadShaderDecoders() : {} };
  let options = mayIncludeFile(shader.code) ? readShaderIncludes(snapshot, shader, base, compressed) : base;
  if (options === 'needs-decoders')
    options = readShaderIncludes(
      snapshot,
      shader,
      { renderingMethod, decoders: await loadShaderDecoders() },
      true
    );
  if (!options || options === 'needs-decoders') return undefined;
  try {
    return parsedShader(shader.code, { ...options, file: shader.file }).tree.uniforms;
  } catch (error) {
    if (error instanceof ShadingLanguageError) return undefined;
    throw error;
  }
}

/** A node with no mounted slot still exposes its material's instance declarations. */
export function declaredDefaults(
  tree: LiveTree,
  link: LiveLink,
  ancestors: readonly LiveLink[],
  { loader, method, settings }: DeclarationScene,
  name?: string
): Promise<ReadonlyMap<string, VariantValue>> {
  const { step } = link;
  let children: ReturnType<typeof settledMaterialChildren> | undefined;
  return settledRead(loader, async (snapshot, loadedFile, cache) => {
    const defaults = new Map<string, VariantValue>();
    let drawn = importedSurfacesOf(tree, link);
    const { type, rawProperties } = step.node;
    if (
      descendsFromClass(type, 'CSGShape3D') &&
      hasGeometryBase(type, rawProperties, ancestors.at(-1)?.step.node.type ?? null) &&
      step.groups.some((group) => group.children.length > 0)
    ) {
      const override = snapshot.read(nodeReference(rawProperties['material_override'], step.scope), MATERIAL);
      if (override.status === 'pending') return defaults;
      if (!override.value) {
        const active = await (children ??= settledMaterialChildren(tree, link, loader, 'csg'));
        if (active?.paths.length) {
          const patches = liveScenePassResults(liveNodePatches, active.tree, snapshot);
          const { combinedMaterials } = await loadCsgMaterials();
          drawn =
            (await combinedMaterials(
              active.tree,
              active.link,
              patches,
              loadedFile,
              loader,
              settings,
              cache
            )) ?? null;
        }
      }
    }
    for (const shader of shaders(snapshot, step, ancestors, drawn)) {
      const declarations = await readDeclarations(snapshot, shader, method);
      if (!declarations) continue;
      for (const uniform of declarations) {
        if (uniform.scope !== 'instance' || defaults.has(uniform.name)) continue;
        if (name !== undefined && name !== uniform.name) continue;
        const value = instanceDefaultValue(instanceUniformDefault(uniform));
        if (value) defaults.set(uniform.name, value);
        if (name !== undefined) return defaults;
      }
    }
    return defaults;
  });
}
