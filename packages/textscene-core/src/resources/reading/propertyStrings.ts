import { perObject } from '@textscene/utils/perObject';
import { propertyWrites } from '../../parser/overridePropertyWrites.js';

type Properties = Readonly<Record<string, string>>;

// A collision adds one candidate. The read compares its names and strings in order before it reuses it.
const HASH_MULTIPLIER = 31;
// Textures and meshes can store megabytes in one string. Only the exact comparison needs all of it.
const MAX_HASH_SAMPLES = 256;

function hashString(hash: number, text: string): number {
  hash = Math.imul(hash, HASH_MULTIPLIER) + text.length;
  const stride = Math.max(1, Math.ceil(text.length / MAX_HASH_SAMPLES));
  for (let i = 0; i < text.length; i += stride) hash = Math.imul(hash, HASH_MULTIPLIER) + text.charCodeAt(i);
  return hash | 0;
}

export const indexProperties = perObject((properties: Properties) => {
  const writes = propertyWrites(properties);
  let hash = 0;
  for (const [name, value] of writes) {
    hash = hashString(hashString(hash, name), value);
  }
  return { writes, hash };
});

export function samePropertyStrings(a: Properties, b: Properties): boolean {
  if (a === b) return true;
  const left = indexProperties(a).writes;
  const right = indexProperties(b).writes;
  return (
    left.length === right.length &&
    left.every(([name, value], i) => {
      const [rightName, rightValue] = right[i]!;
      return name === rightName && value === rightValue;
    })
  );
}
