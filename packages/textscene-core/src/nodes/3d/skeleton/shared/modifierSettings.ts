import { indexedKeyRegex, declaredLeafResolver } from '../../../../godot/classdb/indexedKey.js';
import { stringToInt } from '../../../../godot/string/string.js';
import { propertyWrites } from '../../../../parser/overridePropertyWrites.js';
import { castVariant } from '../../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../../godot/variant/variantType.js';
import { storedReal } from '../../../../godot/math/real.js';
import type { Vector3 } from '../../../../godot/math/vector.js';
import { fileBoolArgument, fileFloatArgument } from '../../../../godot/variant/variantParser.js';
import { floatOr, intOr } from '../../../../parser/valueParsers.js';
import { readVariant } from '../../../../godot/variant/strToVar.js';
import { SECTION_READING } from '../../../../godot/variant/tagReader.js';
import { stringify } from '../../../../godot/variant/variantStringify.js';

export type SettingLeafSetter<Setting> = (setting: Setting, value: string, context: string) => void;

const SETTING_KEY = indexedKeyRegex('^settings/(#)/(.+)$', 'to_int');

const CHAIN_KEY = indexedKeyRegex('^chains/(#)/(.+)$', 'to_int');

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
  owner: string,
  properties: Record<string, string>,
  create: () => Setting,
  leafSetters: Readonly<Record<string, SettingLeafSetter<Setting>>>
): Setting[] {
  const settings: Setting[] = [];
  applyModifierWrites(
    owner,
    properties,
    leafSetters,
    'settings',
    (raw, context) => resize(settings, intOr(raw, settings.length, context), create),
    (index) => settings[index]
  );
  return settings;
}

/** @canonical Apply indexed chain and setting writes in file order with family-specific storage */
export function applyModifierWrites<Setting>(
  owner: string,
  properties: Record<string, string>,
  leafSetters: Readonly<Record<string, SettingLeafSetter<Setting>>>,
  family: 'settings' | 'chains',
  setCount: (raw: string, context: string) => void,
  at: (index: number) => Setting | undefined
): void {
  const count = family === 'chains' ? 'chain_count' : 'setting_count';
  const pattern = family === 'chains' ? CHAIN_KEY : SETTING_KEY;
  const resolve = declaredLeafResolver(Object.keys(leafSetters));
  for (const [key, value] of propertyWrites(properties)) {
    if (key === count) {
      setCount(value, `${owner} ${count}`);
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

// Bound allocation for untrusted setting counts.
const MAX_SETTING_COUNT = 10_000;

// bone_constraint_3d.cpp:131-150, ik_modifier_3d.h:96-117
function resize<Setting>(settings: Setting[], count: number, create: () => Setting): void {
  if (count < 0 || count > MAX_SETTING_COUNT) return;
  settings.length = Math.min(settings.length, count);
  while (settings.length < count) settings.push(create());
}
