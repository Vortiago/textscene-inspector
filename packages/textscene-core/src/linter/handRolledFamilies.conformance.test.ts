import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pastCountArmsOf } from './testing/pastCountArms.js';
import type { IndexedFamily } from '../godot/classdb/indexedFamily.js';
import * as handRolled from '../godot/classdb/handRolledFamilies.js';
import { DECLARED_FAMILIES } from './testing/declaredFamilies.js';
import { atLeast, linterDir, walk } from './testing/ruleNameScrape.js';
import './testing/testkit';
// The owners' rules, which `pastCountArmsOf` finds only once they register.
import '../nodes/2d/ui/graphnode/index.linter.js';
import '../nodes/physics/3d/softbody3d/index.linter.js';
import '../resources/skin/index.linter.js';
import '../resources/skeleton/skeletonmodificationstack2d/index.linter.js';

const srcDir = resolve(linterDir, '..');
const families: IndexedFamily[] = Object.values(handRolled);

/** A file and prefix whose keys belong to another class's family of the same prefix. */
const OTHER_OWNERS: Readonly<Record<string, string>> = {
  'resources/tileset/decode.ts occlusion_layer_': "TileData's own polygons (tile_set.cpp:6709)",
  'resources/tileset/tileCollisionPolygons.ts physics_layer_': "TileData's own polygons (tile_set.cpp:6761)",
};

const identity = (family: IndexedFamily) => `${family.owner} ${family.prefix}`;

describe.each(families)('$owner $prefix', (family) => {
  if (family.outOfBounds.policy === 'assigned') {
    it('has no past-count rule, since the class assigns an index past the length', () => {
      expect(pastCountArmsOf(family)).toHaveLength(0);
    });
    return;
  }
  it('has a past-count rule grounded at the declared line', () => {
    expect(pastCountArmsOf(family)).toHaveLength(1);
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

describe('the family readers', () => {
  const sources = productionSources();

  it.each(Object.values(DECLARED_FAMILIES).map(identity))('spell no %s key by hand', (name) => {
    const prefix = name.split(' ')[1]!;
    const handSpelled = new RegExp(
      `(?:indexedKeyRegex\\(\\s*'\\^|(?:visitIndexedKeys|indexedElements)\\(\\s*[^,]+,\\s*')${prefix}`
    );
    const offenders = sources
      .filter(({ path, src }) => !(`${path} ${prefix}` in OTHER_OWNERS) && handSpelled.test(src))
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });
});
