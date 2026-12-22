import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';
import { PROPERTY_HINT } from '../../packages/textscene-core/src/godot/classdb/propertyHint.ts';
import { resourceTypeHint } from '../../packages/textscene-core/src/godot/classdb/resourceTypeHint.ts';
import {
  CATALOG_OUT,
  CLASSES_OUT,
  DOUBLE_PROPERTIES_OUT,
  INT_WIDTHS_OUT,
  NODE_DEFAULTS_OUT,
  PROPERTY_METHODS_OUT,
  PROPS_OUT,
  RESOURCE_BASES_OUT,
  RESOURCE_GETTERS_OUT,
  RESOURCE_PROPS_OUT,
} from './build-node-catalog/paths.mjs';

/** `src/godot/classdb/<name>` in the core package. */
function classdbModule(name) {
  return join(REPO_ROOT, 'packages/textscene-core/src/godot/classdb', name);
}

export const OUT = classdbModule('nodeBaseTypes.generated.ts');
export const RESOURCE_OUT = classdbModule('resourceBaseTypes.generated.ts');
export const PROPERTIES_OUT = classdbModule('classProperties.generated.ts');
export const EXCLUSIONS_OUT = classdbModule('resourceTypeExclusions.generated.ts');
export const TYPED_COLLECTIONS_OUT = classdbModule('typedCollectionProperties.generated.ts');
export const VARIANT_PROPERTIES_OUT = classdbModule('variantProperties.generated.ts');
export const CLASS_LIST_OUT = classdbModule('classList.generated.ts');
export const NODE_DEFAULTS_MODULE_OUT = classdbModule('nodeDefaults.generated.ts');
export const PROPERTY_METHODS_MODULE_OUT = classdbModule('propertyMethods.generated.ts');
export const DOUBLE_PROPERTIES_MODULE_OUT = classdbModule('doubleProperties.generated.ts');
export const INT_WIDTHS_MODULE_OUT = classdbModule('intWidths.generated.ts');

/**
 * Refuses to write a table a walk cannot leave. Every consumer (`descendsFromClass`, `classBaseChain`,
 * `ValidatorRegistry`, the gallery's coverage) bounds its own walk, so a cycle hangs none of them
 * but truncates a class's ancestry: the "zero inherited validation" this file prevents.
 */
function assertAcyclic(table, what) {
  for (const start of Object.keys(table)) {
    const seen = new Set([start]);
    for (let at = table[start]; at !== undefined; at = table[at]) {
      if (seen.has(at)) throw new Error(`${what} has a cycle: walking up from ${start} reaches ${at} twice`);
      seen.add(at);
    }
  }
  return table;
}

/**
 * Node-type → immediate-base map, one entry per ClassDB hop of each node's catalog `chain`,
 * abstract ancestors included, so the base-walk reaches a validator on an intermediate class the
 * day it is registered. `Node` is the terminal (it gets no entry) and `Object` is dropped: it is
 * not a node, and the walk must stop somewhere concrete.
 *
 * @param nodes - `node-catalog.json`'s `nodes` array.
 * @returns the derived table, keys sorted so the output diff is stable.
 */
export function deriveBaseTypes(nodes) {
  const derived = new Map();
  for (const node of nodes) {
    // A catalogued class with no ancestry lands in NODE_BASE_TYPES with no base and inherits
    // nothing, a silence the scaffold's catalog check cannot see, since the name is in the
    // catalog. Only `Node` itself has nowhere to go.
    if (node.name !== 'Node' && !node.chain?.length) {
      throw new Error(
        `${node.name} has no chain in the catalog, so it would receive no base and ` +
          `no inherited validator. Re-run \`pnpm nodes:catalog\` against a local Godot.`
      );
    }
    const chain = [node.name, ...(node.chain ?? [])];
    for (let i = 0; i < chain.length - 1; i++) {
      const child = chain[i];
      const parent = chain[i + 1];
      if (child === 'Node' || parent === 'Object') continue;
      const existing = derived.get(child);
      if (existing !== undefined && existing !== parent) {
        throw new Error(`${child} has two different bases in the catalog: '${existing}' and '${parent}'`);
      }
      derived.set(child, parent);
    }
  }
  return assertAcyclic(
    Object.fromEntries([...derived].sort(([a], [b]) => a.localeCompare(b))),
    'the derived node base-type table'
  );
}

/** One `Child: 'Parent',` line per entry, in the object literal's indentation. */
function renderEntries(table) {
  return Object.entries(table)
    .map(([child, parent]) => `  ${child}: '${parent}',`)
    .join('\n');
}

/**
 * The module source for a derived table.
 *
 * @param table - output of {@link deriveBaseTypes}.
 * @param version - the catalog's Godot version, quoted in the header so a
 *   reader can tell which engine the ancestry came from.
 */
function renderModule(table, version) {
  const entries = renderEntries(table);
  return `/**
 * Node-type → base-type table, derived from Godot ${version}'s ClassDB.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 *
 * One entry per hop of every catalogued node's ancestry, so abstract classes
 * that no scene can instantiate still appear as somebody's base. \`Node\` is the
 * terminal and has no entry. Merged with the hand-written exceptions in
 * nodeBaseTypes.ts, which is what every domain imports.
 */

export const CATALOG_BASE_TYPES: Readonly<Record<string, string>> = Object.freeze({
${entries}
});
`;
}

/**
 * The module source for the Resource hierarchy. `resource-bases.json` arrives flattened to one
 * hop per class, since the catalog's `chain` covers instantiable node classes only and every
 * class declaring a material or mesh property is abstract. So nothing is derived: it becomes an
 * importable table, checked in because CI has no engine.
 *
 * @param table - `resource-bases.json`, class → immediate base.
 * @param version - the engine both captures came from.
 */
function renderResourceModule(table, version) {
  return `/**
 * Resource-type → base-type table, derived from Godot ${version}'s ClassDB.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 *
 * Every Resource class, instantiable or not and property-declaring or not:
 * \`StandardMaterial3D\` declares nothing and \`BaseMaterial3D\`, which declares
 * the material properties, is abstract, so a table filtered on either would
 * break the one chain a scene names. \`Resource\` is the terminal and has no
 * entry. ValidatorRegistry.ts merges it with the node table to build the walk.
 */

export const RESOURCE_BASE_TYPES_GENERATED: Readonly<Record<string, string>> = Object.freeze({
${renderEntries(table)}
});
`;
}

/**
 * One class's property rows, each a `[name, type, hint, hint_string]` tuple in the
 * capture's own order. The tuple keeps the generated file near the two captures' size,
 * since every row ships to the VS Code host bundle for hover and completion.
 */
function renderPropertyRows(rows) {
  return rows
    .map((row) => {
      const setterType = row.setter_type === undefined ? '' : `, ${row.setter_type}`;
      return `    [${JSON.stringify(row.name)}, ${row.type}, ${row.hint}, ${JSON.stringify(row.hint_string)}${setterType}],`;
    })
    .join('\n');
}

/** One frozen `class → rows` constant, its classes sorted so the output diff is stable. */
function renderPropertyTable(name, properties) {
  const classes = Object.entries(properties)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([className, rows]) => `  ${JSON.stringify(className)}: [\n${renderPropertyRows(rows)}\n  ],`)
    .join('\n');
  return (
    `export const ${name}: Readonly<Record<string, readonly ClassPropertyRow[]>> = Object.freeze({\n` +
    `${classes}\n});\n`
  );
}

// class_db.cpp:1655-1659
export function setterlessProperties(nodeProperties, resourceProperties) {
  const out = {};
  for (const [className, rows] of Object.entries({ ...nodeProperties, ...resourceProperties })) {
    const names = rows.filter((row) => row.has_setter === false).map((row) => row.name);
    if (names.length > 0) out[className] = names;
  }
  return out;
}

function renderSetterlessTable(setterless) {
  const classes = Object.entries(setterless)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([className, names]) =>
        `  ${JSON.stringify(className)}: [${names.map((n) => JSON.stringify(n)).join(', ')}],`
    )
    .join('\n');
  return (
    `/** The rows each class binds with no setter: the loader drops their write (class_db.cpp:1655-1659). */\n` +
    `export const SETTERLESS_PROPERTIES: Readonly<Record<string, readonly string[]>> = Object.freeze({\n` +
    `${classes}\n});\n`
  );
}

/**
 * The module source for the ClassDB property tables. A class gets rows only where it declares a
 * property of its own. A reader finds an inherited property by walking the base chain, as the
 * engine's `_get_property_list` does.
 *
 * @param nodeProperties - `node-properties.json`, class → own rows.
 * @param resourceProperties - `resource-properties.json`, class → own rows.
 * @param version - the catalog's Godot version.
 */
function renderPropertiesModule(nodeProperties, resourceProperties, version) {
  return `/**
 * ClassDB property rows, derived from Godot ${version}'s ClassDB captures.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 *
 * Each row is \`[name, Variant::Type, PropertyHint, hint_string]\`, the numbers
 * \`node-properties.json\` and \`resource-properties.json\` record, with the \`Variant::Type\` of
 * the setter's value argument fifth where it differs from the property's. A class appears only
 * where it declares a property of its own: a reader finds an inherited property by walking
 * the base chain in \`nodeBaseTypes\` or \`classBaseTypes\`.
 */

export type ClassPropertyRow = readonly [
  name: string,
  type: number,
  hint: number,
  hintString: string,
  setterType?: number,
];

/** The Godot release the rows come from, which a bound read from a row cites (ADR-0032). */
export const CLASSDB_CAPTURE_VERSION = '${releaseOf(version)}';

${renderPropertyTable('NODE_CLASS_PROPERTIES', nodeProperties)}
${renderPropertyTable('RESOURCE_CLASS_PROPERTIES', resourceProperties)}
${renderSetterlessTable(setterlessProperties(nodeProperties, resourceProperties))}`;
}

/** Whether a resource hint excludes a class. */
function excludesAClass(row) {
  return row.hint === PROPERTY_HINT.RESOURCE_TYPE && resourceTypeHint(row.hint_string).excluded.length > 0;
}

/** A row's resource hint string, or `''` for another hint, which excludes nothing. */
function resourceHintOf(row) {
  return row.hint === PROPERTY_HINT.RESOURCE_TYPE ? row.hint_string : '';
}

/** Whether `className` declares `name` again below an ancestor whose slot of that name excludes a class. */
function redeclaresExcludingSlot(className, name, excludingByClass, bases) {
  for (let at = bases[className]; at !== undefined; at = bases[at]) {
    if (excludingByClass.get(at)?.has(name)) return true;
  }
  return false;
}

/**
 * Class → property → hint string, for each resource slot whose hint excludes a class and for each
 * nearer declaration of such a slot, under the class that declares it. The linter walks this
 * table alone, so a nearer row must be here for its hint to win. The full property table is too
 * large for the linter's bundles.
 *
 * @param properties - class → own rows, the node and resource captures merged.
 * @param bases - class → immediate base over both hierarchies, acyclic.
 */
export function deriveResourceTypeExclusions(properties, bases) {
  const excludingByClass = new Map(
    Object.entries(properties).map(([className, rows]) => [
      className,
      new Set(rows.filter(excludesAClass).map((row) => row.name)),
    ])
  );
  const exclusions = {};
  for (const className of Object.keys(properties).sort((a, b) => a.localeCompare(b))) {
    const kept = properties[className].filter(
      (row) => excludesAClass(row) || redeclaresExcludingSlot(className, row.name, excludingByClass, bases)
    );
    if (kept.length > 0)
      exclusions[className] = Object.fromEntries(kept.map((row) => [row.name, resourceHintOf(row)]));
  }
  return exclusions;
}

/**
 * The module source for the exclusion table.
 *
 * @param exclusions - output of {@link deriveResourceTypeExclusions}.
 * @param version - the catalog's Godot version.
 */
function renderExclusionsModule(exclusions, version) {
  const classes = Object.entries(exclusions)
    .map(([className, slots]) => {
      const rows = Object.entries(slots)
        .map(([name, hintString]) => `    ${JSON.stringify(name)}: ${JSON.stringify(hintString)},`)
        .join('\n');
      return `  ${JSON.stringify(className)}: {\n${rows}\n  },`;
    })
    .join('\n');
  return `/**
 * The resource slots whose \`PROPERTY_HINT_RESOURCE_TYPE\` hint excludes a class with a \`-\` prefix,
 * and each nearer declaration of such a slot, derived from Godot ${version}'s ClassDB captures.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 *
 * Each entry is class → property → hint string, under the class that declares the property. A
 * reader finds an inherited slot by walking the base chain in \`classBaseTypes\`.
 */

export const RESOURCE_TYPE_EXCLUSIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
${classes}
});
`;
}

/**
 * The module source for the typed collection table. A binary file stores no element type: the
 * loader types a value as the property's getter types it (`resource_format_binary.cpp:846-868`),
 * so the capture reads each getter, not its hint.
 *
 * @param typed - `resource-getters.json`'s `collections`, class → property → prefix.
 */
function renderTypedCollectionsModule(typed, version) {
  const classes = Object.entries(typed)
    .map(([className, slots]) => {
      const rows = Object.entries(slots)
        .map(([name, text]) => `    ${JSON.stringify(name)}: ${JSON.stringify(text)},`)
        .join('\n');
      return `  ${JSON.stringify(className)}: {\n${rows}\n  },`;
    })
    .join('\n');
  return `/**
 * The resource properties whose value Godot types as \`Array[T]\` or \`Dictionary[K, V]\`, with the
 * prefix its text writer puts on the value, derived from Godot ${version}'s getter captures.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 *
 * Each entry is class → property → prefix, under the class that declares the property. A reader
 * finds an inherited property by walking the base chain in \`classBaseTypes\`.
 */

export const TYPED_COLLECTION_PROPERTIES: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
${classes}
});
`;
}

/**
 * The module source for the stored properties declared as a Variant.
 *
 * @param variantProperties - `resource-getters.json`'s `variantProperties`, class → names.
 */
function renderVariantPropertiesModule(variantProperties, version) {
  return `/**
 * The stored properties each instantiable resource class declares as a Variant, with any it adds
 * at run time, derived from Godot ${version}'s captures.
 * The text saver keeps a Nil only on such a property, and leaves out an empty Object
 * (\`resource_format_text.cpp:1980\`).
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 */

export const VARIANT_PROPERTIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
${renderNamesTable(variantProperties)}
});
`;
}

/** One `class: [names]` table, as module source. */
function renderNamesTable(table) {
  return Object.entries(table)
    .map(([className, names]) => {
      const rows = names.map((name) => `    ${JSON.stringify(name)},`).join('\n');
      return `  ${JSON.stringify(className)}: [\n${rows}\n  ],`;
    })
    .join('\n');
}

/** The module source for the properties that keep a double. */
function renderDoublePropertiesModule(table, version) {
  return `/**
 * The Node and Resource properties whose setter takes a \`double\`, from Godot ${version}'s
 * \`--dump-extension-api\`. Every other float setter takes a 32-bit \`float\` or \`real_t\`.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 */

export const DOUBLE_PROPERTIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
${renderNamesTable(table)}
});
`;
}

/** The module source for the integer properties that are not int32. */
function renderIntWidthsModule(table, version) {
  return `/**
 * The Node and Resource properties whose setter takes another integer width than int32, from Godot ${version}'s
 * \`--dump-extension-api\`. A \`BitField<T>\` keeps the 32 bits of its enum.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 */

export const INT_WIDTHS: Readonly<Record<string, Readonly<Record<string, 'uint32' | 'int64'>>>> = Object.freeze({
${renderTextTable(table)}
});
`;
}

/** One `class: { property: text }` table, as module source. */
function renderTextTable(table) {
  return Object.entries(table)
    .map(([className, values]) => {
      const rows = Object.entries(values)
        .map(([name, text]) => `    ${JSON.stringify(name)}: ${JSON.stringify(text)},`)
        .join('\n');
      return `  ${JSON.stringify(className)}: {\n${rows}\n  },`;
    })
    .join('\n');
}

/**
 * The module source for the Node property defaults and the properties no file stores.
 *
 * @param defaults - `node-defaults.json`.
 */
function renderNodeDefaultsModule({ declared, overrides, derived }, version) {
  const derivedRows = Object.entries(derived)
    .map(([className, rows]) => {
      const lines = rows.map(
        ([name, type, hasSetter]) => `    [${JSON.stringify(name)}, ${type}, ${hasSetter}],`
      );
      return `  ${JSON.stringify(className)}: [\n${lines.join('\n')}\n  ],`;
    })
    .join('\n');
  return `/**
 * The default of each stored Node property and the properties a script reaches that no file
 * stores, derived from Godot ${version}'s \`class_get_property_default_value\` captures.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 *
 * \`NODE_DEFAULTS\` holds each value as \`var_to_str\` writes it, under the class that declares the
 * property. \`NODE_DEFAULT_OVERRIDES\` holds, per instantiable class, each value that differs from
 * it. \`DERIVED_NODE_PROPERTIES\` rows are \`[name, Variant::Type, has setter]\`.
 */

export const NODE_DEFAULTS: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
${renderTextTable(declared)}
});

export const NODE_DEFAULT_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
${renderTextTable(overrides)}
});

export type DerivedPropertyRow = readonly [name: string, type: number, hasSetter: boolean];

export const DERIVED_NODE_PROPERTIES: Readonly<Record<string, readonly DerivedPropertyRow[]>> = Object.freeze({
${derivedRows}
});
`;
}

/** The module source for the setter and getter names a script calls a property by. */
function renderPropertyMethodsModule(table, version) {
  const rows = Object.entries(table)
    .map(([className, list]) => {
      const lines = list.map((row) => `    ${JSON.stringify(row)},`);
      return `  ${JSON.stringify(className)}: [\n${lines.join('\n')}\n  ],`;
    })
    .join('\n');
  return `/**
 * The setter and getter of each Node property a script calls by another name than \`set_\` or
 * \`get_\` and the property's, or with an index, from Godot ${version}'s \`--dump-extension-api\`.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 *
 * Rows are \`[name, setter, getter, index]\`: an empty name for none, the index only where one passes.
 */

export type PropertyMethodsRow =
  | readonly [name: string, setter: string, getter: string]
  | readonly [name: string, setter: string, getter: string, index: number];

export const PROPERTY_METHODS: Readonly<Record<string, readonly PropertyMethodsRow[]>> = Object.freeze({
${rows}
});
`;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** @example `4.6.3.stable.fedora.7d41c59c4` gives `4.6.3`. */
export function releaseOf(version) {
  return version.split('.').slice(0, 3).join('.');
}

/** The engine version a capture run recorded in the catalog. */
function godotVersionOf(catalog) {
  return catalog.godotVersion ?? 'unknown';
}

/** The typed collection module the committed artifact must equal. */
export function renderFromTypedCollectionCaptures() {
  const catalog = readJson(CATALOG_OUT);
  return renderTypedCollectionsModule(readJson(RESOURCE_GETTERS_OUT).collections, godotVersionOf(catalog));
}

/** The Variant property module the committed artifact must equal. */
export function renderFromVariantPropertyCaptures() {
  const catalog = readJson(CATALOG_OUT);
  return renderVariantPropertiesModule(
    readJson(RESOURCE_GETTERS_OUT).variantProperties,
    godotVersionOf(catalog)
  );
}

/** `resource-bases.json`, refused when cyclic. Flattened, so unlike the node side no chain shape rules a cycle out. */
function readResourceBases() {
  return assertAcyclic(readJson(RESOURCE_BASES_OUT), 'resource-bases.json');
}

/** The exclusion module the committed artifact must equal. */
export function renderFromExclusionCaptures() {
  const catalog = readJson(CATALOG_OUT);
  const properties = {
    ...readJson(PROPS_OUT),
    ...readJson(RESOURCE_PROPS_OUT),
  };
  const bases = { ...deriveBaseTypes(catalog.nodes), ...readResourceBases() };
  return renderExclusionsModule(deriveResourceTypeExclusions(properties, bases), godotVersionOf(catalog));
}

/** The property module the committed artifact must equal. */
export function renderFromPropertyCaptures() {
  const catalog = readJson(CATALOG_OUT);
  const nodeProperties = readJson(PROPS_OUT);
  const resourceProperties = readJson(RESOURCE_PROPS_OUT);
  return renderPropertiesModule(nodeProperties, resourceProperties, godotVersionOf(catalog));
}

/** The Node defaults module the committed artifact must equal. */
export function renderFromNodeDefaultCaptures() {
  const catalog = readJson(CATALOG_OUT);
  return renderNodeDefaultsModule(readJson(NODE_DEFAULTS_OUT), godotVersionOf(catalog));
}

/** The property method module the committed artifact must equal. */
export function renderFromPropertyMethodCaptures() {
  const catalog = readJson(CATALOG_OUT);
  return renderPropertyMethodsModule(readJson(PROPERTY_METHODS_OUT), godotVersionOf(catalog));
}

/** The double property module the committed artifact must equal. */
export function renderFromDoublePropertyCaptures() {
  const catalog = readJson(CATALOG_OUT);
  return renderDoublePropertiesModule(readJson(DOUBLE_PROPERTIES_OUT), godotVersionOf(catalog));
}

/** The integer width module the committed artifact must equal. */
export function renderFromIntWidthCaptures() {
  const catalog = readJson(CATALOG_OUT);
  return renderIntWidthsModule(readJson(INT_WIDTHS_OUT), godotVersionOf(catalog));
}

/** The module source the committed artifact must equal. */
export function renderFromCatalog() {
  const catalog = readJson(CATALOG_OUT);
  return renderModule(deriveBaseTypes(catalog.nodes), godotVersionOf(catalog));
}

/**
 * The Resource module the committed artifact must equal.
 *
 * The version comes from the catalog because the two captures are written by
 * one engine run; `resource-bases.json` is a bare map with nowhere to put it.
 */
export function renderFromResourceBases() {
  const catalog = readJson(CATALOG_OUT);
  return renderResourceModule(readResourceBases(), godotVersionOf(catalog));
}

/** The module source for every ClassDB class, one `Name: ['Base', instantiable, editor]` row each. */
function renderClassListModule(classes, version) {
  const rows = Object.entries(classes)
    .map(
      ([name, [base, instantiable, editor]]) =>
        `  ${name}: [${JSON.stringify(base)}, ${instantiable}, ${editor}],`
    )
    .join('\n');
  return `/**
 * Every ClassDB class, derived from Godot ${version}'s ClassDB.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 */

export type ClassRow = readonly [base: string, instantiable: boolean, editor: boolean];

export const CLASSDB_CLASSES: Readonly<Record<string, ClassRow>> = Object.freeze({
${rows}
});
`;
}

/** The class list module the committed artifact must equal. */
export function renderFromClassList() {
  const catalog = readJson(CATALOG_OUT);
  return renderClassListModule(assertAcyclicClasses(readJson(CLASSES_OUT)), godotVersionOf(catalog));
}

function assertAcyclicClasses(classes) {
  const bases = Object.fromEntries(
    Object.entries(classes)
      .filter(([, [base]]) => base !== '')
      .map(([name, [base]]) => [name, base])
  );
  assertAcyclic(bases, 'classdb-classes.json');
  return classes;
}

// Only write when run as a CLI, so the test can import the derivation.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const describeBaseTypes = (source) => `${source.match(/^ {2}\w+: '/gm)?.length ?? 0} base-type entries`;
  const describeProperties = (source) => `${source.match(/^\s*\["/gm)?.length ?? 0} property rows`;
  const describeNestedRows = (label) => (source) => `${source.match(/^ {4}"/gm)?.length ?? 0} ${label}`;
  const artifacts = [
    [OUT, renderFromCatalog(), describeBaseTypes],
    [RESOURCE_OUT, renderFromResourceBases(), describeBaseTypes],
    [PROPERTIES_OUT, renderFromPropertyCaptures(), describeProperties],
    [EXCLUSIONS_OUT, renderFromExclusionCaptures(), describeNestedRows('excluding slots')],
    [TYPED_COLLECTIONS_OUT, renderFromTypedCollectionCaptures(), describeNestedRows('typed collections')],
    [VARIANT_PROPERTIES_OUT, renderFromVariantPropertyCaptures(), describeNestedRows('Variant properties')],
    [
      CLASS_LIST_OUT,
      renderFromClassList(),
      (source) => `${source.match(/^ {2}\w+: \[/gm)?.length ?? 0} classes`,
    ],
    [NODE_DEFAULTS_MODULE_OUT, renderFromNodeDefaultCaptures(), describeNestedRows('default rows')],
    [PROPERTY_METHODS_MODULE_OUT, renderFromPropertyMethodCaptures(), describeProperties],
    [
      DOUBLE_PROPERTIES_MODULE_OUT,
      renderFromDoublePropertyCaptures(),
      describeNestedRows('double properties'),
    ],
    [INT_WIDTHS_MODULE_OUT, renderFromIntWidthCaptures(), describeNestedRows('integer widths')],
  ];
  for (const [path, source, describe] of artifacts) {
    writeFileSync(path, source);
    console.log(`Wrote ${path} — ${describe(source)}.`);
  }
}
