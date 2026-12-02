import { perObject } from '@textscene/utils/perObject';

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
  const names = Object.keys(properties);
  let hash = 0;
  for (const name of names) {
    hash = hashString(hashString(hash, name), properties[name]!);
  }
  return { names, hash };
});

export function samePropertyStrings(a: Properties, b: Properties): boolean {
  if (a === b) return true;
  const left = indexProperties(a).names;
  const right = indexProperties(b).names;
  return left.length === right.length && left.every((name, i) => name === right[i] && a[name] === b[name]);
}
