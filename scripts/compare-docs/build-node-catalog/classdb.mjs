/** What Godot says exists, and what this previewer says it parses. */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCoreParser } from '../loadCoreLinter.mjs';
import { ENUM_GD } from './paths.mjs';

/**
 * The types the lenient parser recognises, read from the live registry, not
 * scraped from source: a loop over `TWO_D_PHYSICS_TYPES` registers types with
 * no string literal to match. `coverage-report.mjs` reads the same registry.
 */
export async function supportedTypes() {
  const { nodeRegistry } = await loadCoreParser();
  return new Set(nodeRegistry.getAllTypeNames());
}

/** The JSON blob printed on the line after `marker`. */
function blobAfter(out, marker, what) {
  const at = out.indexOf(marker);
  if (at === -1) throw new Error(`Godot did not emit ${what}. Output:\n${out.slice(-800)}`);
  return JSON.parse(
    out
      .slice(at + marker.length)
      .trim()
      .split('\n')[0]
  );
}

/** One engine run for all seven answers: start-up dominates, and two runs could straddle a version. */
export function enumerateGodotNodes() {
  const proj = mkdtempSync(join(tmpdir(), 'godot-nodes-'));
  const res = spawnSync('xvfb-run', ['-a', 'godot', '--headless', '--path', proj, '-s', ENUM_GD], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  // `error` carries a spawn failure that a null `status` does not name: ENOENT,
  // a timeout, or ENOBUFS past Node's stdout cap. Without it the marker search
  // blames the engine for a spawn that produced no output.
  if (res.error) {
    throw new Error(`Could not run Godot to build the catalog: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(
      `Godot exited ${res.status} while building the catalog:\n${(res.stderr ?? '').slice(-800)}`
    );
  }
  const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
  return {
    classes: blobAfter(out, '###NODES_JSON###', 'the node list'),
    properties: blobAfter(out, '###PROPS_JSON###', 'the property list'),
    resourceProperties: blobAfter(out, '###RESOURCE_PROPS_JSON###', 'the resource property list'),
    resourceBases: blobAfter(out, '###RESOURCE_BASES_JSON###', 'the resource base-class map'),
    resourceGetters: blobAfter(out, '###RESOURCE_GETTERS_JSON###', 'the fresh resource values'),
    allClasses: blobAfter(out, '###CLASSES_JSON###', 'the class list'),
    nodeDefaults: blobAfter(out, '###NODE_DEFAULTS_JSON###', 'the node property defaults'),
  };
}

export function godotVersion() {
  return (
    (spawnSync('godot', ['--version'], { encoding: 'utf8' }).stdout ?? '').trim().split('\n')[0] || 'unknown'
  );
}

/** Whether `className` is `ancestor` or descends from it, by the `inherits` links of the dump. */
function descendsFrom(ancestor, className, inheritsOf) {
  for (let c = className; c; c = inheritsOf.get(c)) if (c === ancestor) return true;
  return false;
}

function inheritanceOf(api) {
  return new Map(api.classes.map((c) => [c.name, c.inherits]));
}

/** From `--dump-extension-api`: only it holds `ClassDB::get_property_index` (`extension_api_dump.cpp`). */
export function propertyMethodsFromApi(api) {
  const inheritsOf = inheritanceOf(api);
  const table = {};
  for (const c of api.classes) {
    if (!descendsFrom('Node', c.name, inheritsOf)) continue;
    const rows = (c.properties ?? [])
      .filter(
        (p) =>
          (p.setter ?? '') !== `set_${p.name}` ||
          (p.getter ?? '') !== `get_${p.name}` ||
          p.index !== undefined
      )
      .map((p) => [p.name, p.setter ?? '', p.getter ?? '', ...(p.index === undefined ? [] : [p.index])]);
    if (rows.length > 0) table[c.name] = rows;
  }
  return table;
}

/** Each Node and Resource class with the properties a method sets, and the argument that takes the value. */
function settersByClass(api) {
  const inheritsOf = inheritanceOf(api);
  return api.classes
    .filter((c) => ['Node', 'Resource'].some((root) => descendsFrom(root, c.name, inheritsOf)))
    .map((c) => {
      const methods = new Map((c.methods ?? []).map((method) => [method.name, method]));
      const setters = (c.properties ?? [])
        .map((p) => ({ property: p.name, argument: methods.get(p.setter)?.arguments?.at(-1) }))
        .filter(({ argument }) => argument !== undefined);
      return { className: c.name, setters };
    });
}

/** The Node and Resource properties whose setter takes a `double`, which only the dump states. */
export function doublePropertiesFromApi(api) {
  const table = {};
  for (const { className, setters } of settersByClass(api)) {
    const names = setters
      .filter(({ argument }) => argument.meta === 'double')
      .map(({ property }) => property);
    if (names.length > 0) table[className] = names;
  }
  return table;
}

// A `char32_t` argument converts a float through `int`, so its slot reads as int32 does.
const INT_WIDTH_BY_META = { int32: null, char32: null, uint32: 'uint32', int64: 'int64' };

/** The width of an integer setter's argument, or null for int32. */
function intWidthOf({ type, meta }, slot) {
  // variant.h:501
  if (type.startsWith('bitfield::')) return 'uint32';
  if (type !== 'int') return null;
  if (!Object.hasOwn(INT_WIDTH_BY_META, meta)) {
    throw new Error(
      `expected an integer width that a slot reader has, but the setter of ${slot} takes ${meta}`
    );
  }
  return INT_WIDTH_BY_META[meta];
}

/** The Node and Resource properties whose setter takes another integer width than int32. */
export function intWidthsFromApi(api) {
  const table = {};
  for (const { className, setters } of settersByClass(api)) {
    const widths = setters
      .map(({ property, argument }) => [property, intWidthOf(argument, `${className}.${property}`)])
      .filter(([, width]) => width !== null);
    if (widths.length > 0) table[className] = Object.fromEntries(widths);
  }
  return table;
}

/** The parsed `--dump-extension-api` of a second engine run. */
export function dumpExtensionApi() {
  const dir = mkdtempSync(join(tmpdir(), 'godot-api-'));
  const res = spawnSync('godot', ['--headless', '--dump-extension-api'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (res.error) throw new Error(`Could not run Godot to dump the API: ${res.error.message}`);
  if (res.status !== 0) {
    throw new Error(`Godot exited ${res.status} while dumping the API:\n${(res.stderr ?? '').slice(-800)}`);
  }
  return JSON.parse(readFileSync(join(dir, 'extension_api.json'), 'utf8'));
}
