import { readFileSync } from 'node:fs';
import { join, normalize, relative, sep } from 'node:path';
import { descendsFromClass } from '../../packages/textscene-core/src/godot/classdb/classBaseTypes.ts';
import { createRawNode } from '../../packages/textscene-core/src/parser/rawNode.ts';
import { TscnParserCore } from '../../packages/textscene-core/src/parser/TscnParserCore.ts';
import { resolveExtResourcePath } from '../../packages/textscene-core/src/resources/SubResourceResolver.ts';
import { RES_SCHEME, resolveResPath } from '../../packages/textscene-core/src/resources/resPath.ts';
import { pathUnder } from '../../packages/textscene-core/src/utils/nodePath.ts';
import { resolveProjectRoot } from '../godot-ref/projectRoot.mjs';
import { findScene } from '../compare-docs/sheetSources.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';

const FIXTURE_ROOT = join(REPO_ROOT, 'scenes', 'fixtures') + sep;

function instanceFile(path, ref, resources) {
  const root = resolveProjectRoot(path);
  const origin = RES_SCHEME + relative(root, path).split(sep).join('/');
  const address = resolveExtResourcePath(ref, resources, origin);
  const child = address?.endsWith('.tscn') ? resolveResPath(root, address) : null;
  return child && normalize(child);
}

export function checkFixtureTransforms(scenes, read = readFileSync) {
  const parser = new TscnParserCore();
  const errors = [];
  const cache = new Map();

  function checkScene(path) {
    if (cache.has(path)) return cache.get(path);
    // A cycle has no instance to inherit from (resource_loader.cpp:838-845).
    cache.set(path, null);
    const file = relative(FIXTURE_ROOT, path).split(sep).join('/');
    const { origins, scene, seating } = parser.parse(read(path, 'utf8'), createRawNode);
    const types = new Map();
    for (const { node, line } of origins) {
      const at = seating.pathOf.get(seating.seated.get(node));
      if (node.instance) {
        const child = instanceFile(path, node.instance, scene.externalResources);
        if (!child?.startsWith(FIXTURE_ROOT)) continue;
        const inherited = checkScene(child);
        if (inherited && at !== undefined) {
          for (const [key, type] of inherited) types.set(pathUnder(at, key), type);
        }
      } else if (node.type && at !== undefined) {
        types.set(at, node.type);
      }
      const type = types.get(at) ?? node.type;
      if (!descendsFromClass(type, 'Node3D')) continue;
      // ADR-0035, node_3d.cpp:1526-1531
      for (const key of ['position', 'rotation', 'scale']) {
        if (!Object.hasOwn(node.rawProperties, key)) continue;
        errors.push(
          `${file}:${line} ${node.name} (${type}) uses editor-only ${key}. Use transform = Transform3D(...) instead (ADR-0035).`
        );
      }
    }
    cache.set(path, types);
    return types;
  }

  for (const { file } of scenes) {
    const path = findScene(file);
    if (!path) throw new Error(`[visual] Missing fixture ${file}`);
    // Vendored projects also have goldens, but their scene files are upstream inputs.
    if (path.startsWith(FIXTURE_ROOT)) checkScene(path);
  }
  if (errors.length) throw new Error(`[visual] Invalid fixture transforms\n${errors.join('\n')}`);
}
