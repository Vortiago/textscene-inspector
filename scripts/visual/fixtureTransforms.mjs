import { existsSync, readFileSync } from 'node:fs';
import { join, parse, normalize, relative, sep } from 'node:path';
import { descendsFromClass } from '../../packages/textscene-core/src/godot/classdb/classBaseTypes.ts';
import {
  gltfJsonText,
  isGltfPath,
  requiredGltfExtensions,
  unsupportedRequiredGltfExtensions,
} from '../../packages/textscene-core/src/godot/import/gltf.ts';
import { gltfImportNames } from '../../packages/textscene-core/src/godot/import/gltfImportNames.ts';
import { NODE_3D_UNSTORED_POSE_KEYS } from '../../packages/textscene-core/src/godot/scene/node3d.ts';
import { importGltfOptions, parseImportFile } from '../../packages/textscene-core/src/parser/importParser.ts';
import { createRawNode } from '../../packages/textscene-core/src/parser/rawNode.ts';
import { TscnParserCore } from '../../packages/textscene-core/src/parser/TscnParserCore.ts';
import { resolveExtResourcePath } from '../../packages/textscene-core/src/resources/SubResourceResolver.ts';
import { RES_SCHEME, resolveResPath } from '../../packages/textscene-core/src/resources/resPath.ts';
import { pathUnder } from '../../packages/textscene-core/src/utils/nodePath.ts';
import { resolveProjectRoot } from '../godot-ref/projectRoot.mjs';
import { findScene } from './findScene.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';

function instanceFile(path, ref, resources, repoRoot) {
  const root = resolveProjectRoot(path, repoRoot);
  const origin = RES_SCHEME + relative(root, path).split(sep).join('/');
  const address = resolveExtResourcePath(ref, resources, origin);
  const child = address && resolveResPath(root, address);
  if (!child || !(child.toLowerCase().endsWith('.tscn') || isGltfPath(child))) return null;
  return normalize(child);
}

function gltfTypes(path, read) {
  const text = gltfJsonText(Uint8Array.from(read(path)).buffer);
  if (!text) return new Map();
  const json = JSON.parse(text);
  if (unsupportedRequiredGltfExtensions(requiredGltfExtensions(json)).length) return new Map();
  const sidecar = `${path}.import`;
  const options = existsSync(sidecar) ? parseImportFile(read(sidecar, 'utf8')) : null;
  const { scene } = gltfImportNames(json, { ...importGltfOptions(options), fileName: parse(path).name });
  // ADR-0058 gives paths and kinds. Every spatial kind shares Node3D's storage rules.
  const types = new Map([['', 'Node3D']]);
  for (const node of scene) {
    if (node.kind !== 'animationPlayer') types.set(node.path, 'Node3D');
  }
  return types;
}

function reportUnstoredPose(errors, file, { node, line }, type) {
  if (!descendsFromClass(type, 'Node3D')) return;
  for (const key of NODE_3D_UNSTORED_POSE_KEYS) {
    if (!Object.hasOwn(node.rawProperties, key)) continue;
    errors.push(
      `${file}:${line} ${node.name} (${type}) uses nonstored ${key}. Use transform = Transform3D(...) instead (node_3d.cpp:1524-1539).`
    );
  }
}

// Authoring collects diagnostics alongside ordinary lint. Some fixtures intentionally lack resources.
export function checkAuthoredFixtureTransforms(scenes, options) {
  return fixtureTransformErrors(scenes, existsSync, options);
}

// Captures require every local instance to load before the build starts.
export function checkCaptureFixtureTransforms(scenes, options) {
  const errors = fixtureTransformErrors(scenes, () => true, options);
  if (errors.length) throw new Error(`[visual] Invalid fixture transforms\n${errors.join('\n')}`);
}

function fixtureTransformErrors(scenes, includeInstance, { read = readFileSync, repoRoot = REPO_ROOT } = {}) {
  const fixtureRoot = join(repoRoot, 'scenes', 'fixtures') + sep;
  const parser = new TscnParserCore();
  const errors = [];
  const typesByScene = new Map();

  function nodeTypesOf(path, reference) {
    if (typesByScene.has(path)) return typesByScene.get(path);
    // A cycle has no instance to inherit from (resource_loader.cpp:838-845).
    typesByScene.set(path, new Map());
    let types;
    try {
      types = isGltfPath(path) ? gltfTypes(path, read) : sceneTypes(path);
    } catch (cause) {
      if (cause.code !== 'ENOENT') throw cause;
      throw new Error(`[visual] ${reference} references missing scene ${relative(fixtureRoot, path)}`, {
        cause,
      });
    }
    typesByScene.set(path, types);
    return types;
  }

  function sceneTypes(path) {
    const file = relative(fixtureRoot, path).split(sep).join('/');
    const { origins, scene, seating } = parser.parse(read(path, 'utf8'), createRawNode);
    const types = new Map();
    for (const origin of origins) {
      const { node, line } = origin;
      const at = seating.pathOf.get(seating.seated.get(node));
      if (node.instance) {
        const child = instanceFile(path, node.instance, scene.externalResources, repoRoot);
        if (child?.startsWith(fixtureRoot) && includeInstance(child)) {
          const inherited = nodeTypesOf(child, `${file}:${line} ${node.name}`);
          if (at !== undefined) {
            for (const [key, type] of inherited) types.set(pathUnder(at, key), type);
          }
        }
      } else if (node.type && at !== undefined) {
        types.set(at, node.type);
      }
      reportUnstoredPose(errors, file, origin, types.get(at) ?? node.type);
    }
    return types;
  }

  for (const { file } of scenes) {
    const path = findScene(file, repoRoot);
    if (!path) {
      errors.push(`Missing fixture ${file}`);
      continue;
    }
    // Vendored projects also have goldens, but their scene files are upstream inputs.
    if (path.startsWith(fixtureRoot)) nodeTypesOf(path, file);
  }
  return errors;
}
