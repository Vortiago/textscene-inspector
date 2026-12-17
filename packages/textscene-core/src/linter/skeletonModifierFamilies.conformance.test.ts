import { describe, expect, it } from 'vitest';
import { pastCountArmsOf } from './testing/pastCountArms.js';
import type { IndexedFamily } from '../godot/classdb/indexedFamily.js';
import * as declarations from '../godot/classdb/skeletonModifierFamilies.js';
import { CLASSDB_CLASSES } from '../godot/classdb/classList.generated.js';
import { canInstantiate, descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import { node, scene, lint } from './testing/testkit';
import { skeletonRoutes } from './testing/propertyListRoutes/skeletons.js';
import '../nodes/3d/skeleton/aimmodifier3d/index.linter.js';
import '../nodes/3d/skeleton/converttransformmodifier3d/index.linter.js';
import '../nodes/3d/skeleton/copytransformmodifier3d/index.linter.js';
import '../nodes/3d/skeleton/fabrik3d/index.linter.js';
import '../nodes/3d/skeleton/ccdik3d/index.linter.js';
import '../nodes/3d/skeleton/jacobianik3d/index.linter.js';
import '../nodes/3d/skeleton/splineik3d/index.linter.js';
import '../nodes/3d/skeleton/twoboneik3d/index.linter.js';
import '../nodes/3d/skeleton/limitangularvelocitymodifier3d/index.linter.js';
import '../nodes/3d/skeleton/bonetwistdisperser3d/index.linter.js';
import '../nodes/3d/skeleton/springbonesimulator3d/index.linter.js';

const families: IndexedFamily[] = Object.values(declarations);

/** The declared families whose `_set` a key of `type` under `prefix` reaches, most basal first. */
function familiesReached(type: string, prefix: string): IndexedFamily[] {
  const reached = families.filter(
    (family) => family.prefix === prefix && descendsFromClass(type, family.owner)
  );
  return reached.sort((a, b) =>
    descendsFromClass(b.owner, a.owner) ? -1 : descendsFromClass(a.owner, b.owner) ? 1 : 0
  );
}

// A parent's `_set` runs before its subclass's (object.h:430), so the most basal owner refuses first.
const firstRefusal = (family: IndexedFamily): IndexedFamily =>
  familiesReached(family.owner, family.prefix)[0]!;

describe.each(families)('$owner $prefix', (family) => {
  const base = firstRefusal(family);
  if (base === family) {
    it('has a past-count rule grounded at the declared line', () => {
      expect(pastCountArmsOf(family)).toHaveLength(1);
    });
    return;
  }
  it(`has no past-count rule of its own, since ${base.owner}::_set refuses first`, () => {
    expect(pastCountArmsOf(family)).toHaveLength(0);
  });
});

/** A sample key of the family `type` reaches, from the route row of its nearest declared owner. */
function sampleKey(type: string, family: IndexedFamily): string {
  const owners = familiesReached(type, family.prefix)
    .map((reached) => reached.owner)
    .reverse();
  const row = owners
    .flatMap((owner) => skeletonRoutes.filter((route) => route.type === owner))
    .find((route) => route.sample.startsWith(`${family.prefix}0/`));
  if (!row) throw new Error(`expected a ${family.prefix}0/ route row for ${type}, found none`);
  return row.sample;
}

const pastCountRuleNames = new Set(
  families.flatMap((family) => pastCountArmsOf(family).map((arm) => arm.ruleName))
);

const concreteCases = Object.keys(CLASSDB_CLASSES)
  .filter(canInstantiate)
  .flatMap((type) =>
    families
      .filter((family) => firstRefusal(family) === family && descendsFromClass(type, family.owner))
      .map((family) => ({ type, family }))
  );

describe.each(concreteCases)('a $type node', ({ type, family }) => {
  it(`reports an index at ${family.countKey.key} once, through ${family.owner}'s rule`, () => {
    const countKey = family.countKey.key!;
    const key = sampleKey(type, family).replace(`${family.prefix}0/`, `${family.prefix}1/`);
    const reported = lint(scene(node(type, { [countKey]: 1, [key]: '0' })))
      .map((diagnostic) => diagnostic.ruleName!)
      .filter((name) => pastCountRuleNames.has(name));
    expect(reported).toEqual([pastCountArmsOf(family)[0]?.ruleName]);
  });
});

it('covers every concrete SkeletonModifier3D class with a settings or chains family', () => {
  expect(new Set(concreteCases.map(({ type }) => type)).size).toBeGreaterThanOrEqual(11);
});
