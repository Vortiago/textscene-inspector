import '../../resource/linterValidators.js';
import { BUNDLED_SCENE_KEYS, PACKED_SCENE_VERSION } from '../../../godot/scene/packedScene.js';
import { dictionaryField, missingKey } from '../../../godot/variant/dictionaryKeys.js';
import { toInt32 } from '../../../godot/variant/intWidth.js';
import { readVariant } from '../../../godot/variant/strToVar.js';
import { castVariant } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../godot/variant/variantType.js';
import { NIL_VALUE, packedElements, type VariantValue } from '../../../godot/variant/variantValue.js';
import { validatorRegistry, type PropertyValidator } from '../../../linter/ValidatorRegistry.js';
import { accepts, propertyError, v } from '../../../linter/validators/index.js';
import { valueCode } from '../../../linter/validators/v/codes.js';

function intField(bundle: VariantValue, key: string): number {
  const int = castVariant(dictionaryField(bundle, key) ?? NIL_VALUE, VARIANT_TYPE.INT);
  return int.type === VARIANT_TYPE.INT ? toInt32(int.value) : 0;
}

function shortList(bundle: VariantValue, countKey: string, listKey: string, guard: string): string | null {
  const count = intField(bundle, countKey);
  const ints = castVariant(dictionaryField(bundle, listKey) ?? NIL_VALUE, VARIANT_TYPE.PACKED_INT32_ARRAY);
  const size = packedElements(ints).length;
  if (size >= count) return null;
  return `"${countKey}" is ${count}, but "${listKey}" holds ${size} integers (${guard})`;
}

function bundleRefusal(bundle: VariantValue): string | null {
  const missing = missingKey(bundle, BUNDLED_SCENE_KEYS);
  if (missing) return `it has no "${missing.key}" key (${missing.guard})`;
  const version = intField(bundle, 'version');
  if (version > PACKED_SCENE_VERSION)
    return `version ${version} is above ${PACKED_SCENE_VERSION} (packed_scene.cpp:1668)`;
  return (
    shortList(bundle, 'node_count', 'nodes', 'packed_scene.cpp:1672') ??
    shortList(bundle, 'conn_count', 'conns', 'packed_scene.cpp:1676')
  );
}

const dictionaryLiteral = v.dictionary('_bundled');

const bundledValidator: PropertyValidator = accepts((key, value, line) => {
  const malformed = dictionaryLiteral(key, value, line);
  if (malformed) return malformed;
  const read = readVariant(value);
  const refusal = 'value' in read ? bundleRefusal(read.value) : null;
  if (refusal === null) return null;
  return propertyError(
    key,
    line,
    `Property '_bundled' leaves the PackedScene empty: ${refusal}`,
    valueCode('_bundled')
  );
}, 'Dictionary literal of a bundled scene');
bundledValidator.grounding = {
  kind: 'enforced',
  cite: 'packed_scene.cpp:1655-1660, packed_scene.cpp:1668, packed_scene.cpp:1672, packed_scene.cpp:1676',
};

validatorRegistry.registerAll('PackedScene', { _bundled: bundledValidator });
