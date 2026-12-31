import { perObject } from '@textscene/utils/perObject';
import { declaredLeafResolver } from '../../../../godot/classdb/indexedKey.js';
import { familyKeyRegex, type IndexedFamily } from '../../../../godot/classdb/indexedFamily.js';
import { stringToInt } from '../../../../godot/string/string.js';
import { propertyWrites } from '../../../../parser/overridePropertyWrites.js';
import { castVariant } from '../../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../../godot/variant/variantType.js';
import { storedReal } from '../../../../godot/math/real.js';
import type { Quaternion } from '../../../../godot/math/quaternion.js';
import type { Vector3 } from '../../../../godot/math/vector.js';
import { fileBoolArgument, fileFloatArgument } from '../../../../godot/variant/variantParser.js';
import { floatOr, intOr } from '../../../../parser/valueParsers.js';
import { readVariant } from '../../../../godot/variant/strToVar.js';
import { SECTION_READING } from '../../../../godot/variant/tagReader.js';
import { stringify } from '../../../../godot/variant/variantStringify.js';

export type SettingLeafSetter<Setting> = (setting: Setting, value: string, context: string) => void;

export function floatArgument(raw: string | undefined, fallback: number, context: string): number {
  return storedReal(floatOr(raw, fallback, context, fileFloatArgument));
}

export function boolArgument(raw: string | undefined, fallback: boolean): boolean {
  return raw === undefined ? fallback : fileBoolArgument(raw, SECTION_READING, fallback);
}

/** @canonical Read a modifier Vector3 through the file Variant cast */
export function vector3Leaf(raw: string | undefined, fallback: Vector3): Vector3 {
  if (raw === undefined) return fallback;
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return fallback;
  const vector = castVariant(parsed.value, VARIANT_TYPE.VECTOR3);
  if (vector.type !== VARIANT_TYPE.VECTOR3) return fallback;
  const [x, y, z] = vector.value;
  return { x: x!, y: y!, z: z! };
}

/** @canonical Read a modifier Quaternion through the file Variant cast */
export function quaternionLeaf(raw: string | undefined, fallback: Quaternion): Quaternion {
  if (raw === undefined) return fallback;
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return fallback;
  const quaternion = castVariant(parsed.value, VARIANT_TYPE.QUATERNION);
  if (quaternion.type !== VARIANT_TYPE.QUATERNION) return fallback;
  const [x, y, z, w] = quaternion.value;
  return { x: x!, y: y!, z: z!, w: w! };
}

/** @canonical Read a bone name through the file Variant string conversion */
export function stringLeaf(raw: string): string {
  const parsed = readVariant(raw, SECTION_READING);
  return 'error' in parsed ? '' : stringify(parsed.value);
}

/** @canonical Read a modifier node path through the file Variant cast */
export function nodePathLeaf(value: string, fallback: string): string {
  const parsed = readVariant(value, SECTION_READING);
  if ('error' in parsed) return fallback;
  const path = castVariant(parsed.value, VARIANT_TYPE.NODE_PATH);
  return path.type === VARIANT_TYPE.NODE_PATH ? path.value : fallback;
}

/** @canonical Apply indexed SkeletonModifier3D settings in file order */
export function readModifierSettings<Setting>(
  family: IndexedFamily,
  properties: Record<string, string>,
  create: () => Setting,
  leafSetters: Readonly<Record<string, SettingLeafSetter<Setting>>>
): Setting[] {
  const settings: Setting[] = [];
  applyModifierWrites(
    family,
    properties,
    leafSetters,
    (raw, context) => resize(settings, intOr(raw, settings.length, context), create),
    (index) => settings[index]
  );
  return settings;
}

/** @canonical Apply indexed chain and setting writes in file order with family-specific storage */
export function applyModifierWrites<Setting>(
  family: IndexedFamily,
  properties: Record<string, string>,
  leafSetters: Readonly<Record<string, SettingLeafSetter<Setting>>>,
  setCount: (raw: string, context: string) => void,
  at: (index: number) => Setting | undefined
): void {
  const { owner, countKey } = family;
  const pattern = settingKeyPattern(family);
  const resolve = declaredLeafResolver(Object.keys(leafSetters));
  for (const [key, value] of propertyWrites(properties)) {
    if (key === countKey.key) {
      setCount(value, `${owner} ${key}`);
      continue;
    }
    const match = pattern.exec(key);
    if (!match) continue;
    const leaf = resolve(match[2]!);
    const setter = leaf !== null ? leafSetters[leaf] : undefined;
    if (!setter) continue;
    const setting = at(stringToInt(match[1]!));
    if (setting) setter(setting, value, `${owner} ${key}`);
  }
}

const settingKeyPattern = perObject((family: IndexedFamily) => familyKeyRegex(family, '/(.+)$'));

// Bound allocation for untrusted setting counts.
const MAX_SETTING_COUNT = 10_000;

// bone_constraint_3d.cpp:131-150, ik_modifier_3d.h:96-117
function resize<Setting>(settings: Setting[], count: number, create: () => Setting): void {
  if (count < 0 || count > MAX_SETTING_COUNT) return;
  settings.length = Math.min(settings.length, count);
  while (settings.length < count) settings.push(create());
}
