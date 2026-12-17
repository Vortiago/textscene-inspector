import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pastCountArmsOf } from './testing/pastCountArms.js';
import type { IndexedFamily } from '../godot/classdb/indexedFamily.js';
import * as handRolled from '../godot/classdb/handRolledFamilies.js';
import * as propertyList from '../godot/classdb/propertyListFamilies.js';
import { atLeast, linterDir, walk } from './testing/ruleNameScrape.js';
import './testing/testkit';
// The node owners' rules, which `pastCountArmsOf` finds only once they register.
import '../nodes/2d/ui/graphnode/index.linter.js';
import '../nodes/2d/tiles/tilemap/index.linter.js';
import '../nodes/physics/3d/softbody3d/index.linter.js';

const srcDir = resolve(linterDir, '..');
const families: IndexedFamily[] = Object.values(handRolled);

const A_RESOURCE = 'a resource, and pastCountDiagnostic takes a node';

/** A `dropped` family with no past-count rule, and why `pastCountDiagnostic` cannot serve it. */
const DROPPED_WITHOUT_RULE: Readonly<Record<string, string>> = {
  'SoftBody3D attachments/': 'the bound is the length of an array value, which IndexedFamily cannot name',
  'Skin bind/': A_RESOURCE,
  'SkeletonModification2DCCDIK joint_data/': A_RESOURCE,
  'SkeletonModification2DFABRIK joint_data/': A_RESOURCE,
  'SkeletonModification2DJiggle joint_data/': A_RESOURCE,
};

/** A file and prefix whose keys belong to another class's family of the same prefix. */
const OTHER_OWNERS: Readonly<Record<string, string>> = {
  'resources/tileset/decode.ts occlusion_layer_': "TileData's own polygons (tile_set.cpp:6709)",
};

/** The SkeletonModifier3D families still build their validators from literals. */
const UNMOVED_DIR = 'nodes/3d/skeleton/';

const identity = (family: IndexedFamily) => `${family.owner} ${family.prefix}`;

describe.each(families)('$owner $prefix', (family) => {
  if (family.outOfBounds.policy === 'assigned') {
    it('has no past-count rule, since the class assigns an index past the length', () => {
      expect(pastCountArmsOf(family)).toHaveLength(0);
    });
    return;
  }
  it('has a past-count rule, or a named reason it has none', () => {
    const hasRule = pastCountArmsOf(family).length > 0;
    expect(hasRule || identity(family) in DROPPED_WITHOUT_RULE).toBe(true);
  });
});

function productionSources(): { path: string; src: string }[] {
  const files = ['nodes', 'resources', 'scene'].flatMap((dir) =>
    walk(resolve(srcDir, dir), (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  );
  return atLeast(files, 500, 'productionSources').map((file) => ({
    path: relative(srcDir, file).replaceAll('\\', '/'),
    src: readFileSync(file, 'utf8'),
  }));
}

it('names a declared dropped family in each entry of the reasons table', () => {
  const dropped = families.filter((family) => family.outOfBounds.policy === 'dropped').map(identity);
  expect(dropped).toEqual(expect.arrayContaining(Object.keys(DROPPED_WITHOUT_RULE)));
});

describe('the family readers', () => {
  const sources = productionSources().filter(({ path }) => !path.startsWith(UNMOVED_DIR));

  it('build no family validator from a literal prefix or index parse', () => {
    const literal = sources
      .filter(({ src }) => /\bindexedFamilyValidator\(/.test(src))
      .map(({ path }) => path);
    expect(literal).toEqual([]);
  });

  it.each([...families, ...Object.values(propertyList)].map(identity))('spell no %s key by hand', (name) => {
    const prefix = name.split(' ')[1]!;
    const handSpelled = new RegExp(
      `(?:indexedKeyRegex\\(\\s*'\\^|(?:visitIndexedKeys|indexedElements)\\(\\w+, ')${prefix}`
    );
    const offenders = sources
      .filter(({ path, src }) => !(`${path} ${prefix}` in OTHER_OWNERS) && handSpelled.test(src))
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });
});
