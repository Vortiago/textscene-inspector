import { fmix32, hashOneUint64, MURMUR3_SEED, murmur3One32 } from '../math/hashFuncs.js';
import { VARIANT_TYPE as T } from './variantType.js';
import { type VariantValue } from './variantValue.js';

const bits = new DataView(new ArrayBuffer(8));

function stringHash(text: string): number {
  let h = 5381;
  for (const char of text) {
    const point = char.codePointAt(0)!;
    if (!point) break;
    h = (Math.imul(h, 33) + point) >>> 0;
  }
  return h;
}

function realHash(value: number, seed: number, double: boolean): number {
  if (Number.isNaN(value)) value = Number.NaN;
  if (!double) {
    bits.setFloat32(0, value === 0 ? 0 : value, true);
    return murmur3One32(bits.getUint32(0, true), seed);
  }
  bits.setFloat64(0, value === 0 ? 0 : value, true);
  return murmur3One32(bits.getUint32(4, true), murmur3One32(bits.getUint32(0, true), seed));
}

function packedIntegerHash(
  value: Extract<VariantValue, { exactIntegers?: Readonly<Record<number, string>> }>
): number {
  const numbers = value.value;
  if (!numbers.length) return murmur3One32(0, murmur3One32(0));
  let h = MURMUR3_SEED;
  if (value.type === T.PACKED_BYTE_ARRAY) {
    let i = 0;
    for (; i + 4 <= numbers.length; i += 4) {
      h = murmur3One32(
        numbers[i]! | (numbers[i + 1]! << 8) | (numbers[i + 2]! << 16) | (numbers[i + 3]! << 24),
        h
      );
    }
    let tail = 0;
    for (let shift = 0; i < numbers.length; i++, shift += 8) tail |= numbers[i]! << shift;
    tail = Math.imul(tail, 0xcc9e2d51);
    h ^= Math.imul((tail << 15) | (tail >>> 17), 0x1b873593);
    return fmix32(h ^ numbers.length);
  }
  const wide = value.type === T.PACKED_INT64_ARRAY;
  for (let i = 0; i < numbers.length; i++) {
    if (wide) {
      const n = BigInt(value.exactIntegers?.[i] ?? numbers[i]!);
      h = murmur3One32(Number(BigInt.asUintN(32, n)), h);
      h = murmur3One32(Number(BigInt.asUintN(32, n >> 32n)), h);
    } else h = murmur3One32(numbers[i]!, h);
  }
  return fmix32(h ^ (numbers.length * (wide ? 8 : 4)));
}

// node_path.cpp:35-39 hashes the joined names and subnames, with the absolute flag in the result.
function nodePathHash(path: string): number {
  if (!path) return 0;
  const absolute = path.startsWith('/');
  const [names = '', ...rest] = (absolute ? path.slice(1) : path).split(':');
  const subnames = rest.join(':');
  const pair = (BigInt(stringHash(names)) << 32n) | BigInt(stringHash(subnames));
  const hash = hashOneUint64(pair);
  return absolute ? hash : ~hash >>> 0;
}

// variant.cpp:2805-3131 hashes the stored elements independently of container constraints.
export function variantKeyHash(
  value: Exclude<VariantValue, { type: typeof T.OBJECT | typeof T.ARRAY | typeof T.DICTIONARY }>
): number {
  switch (value.type) {
    case T.NIL:
      return 0;
    case T.BOOL:
      return Number(value.value);
    case T.INT:
    case T.RID:
      return hashOneUint64(BigInt(value.exactInteger ?? value.value));
    case T.FLOAT:
      return realHash(value.value, MURMUR3_SEED, true);
    case T.STRING:
    case T.STRING_NAME:
      return stringHash(value.value);
    case T.NODE_PATH:
      return nodePathHash(value.value);
    case T.CALLABLE:
      return fmix32(murmur3One32(0, murmur3One32(0, stringHash(''))));
    case T.SIGNAL:
      return murmur3One32(0, murmur3One32(0, stringHash('')));
    case T.PACKED_BYTE_ARRAY:
    case T.PACKED_INT32_ARRAY:
    case T.PACKED_INT64_ARRAY:
      return packedIntegerHash(value);
    case T.PACKED_STRING_ARRAY: {
      let h = MURMUR3_SEED;
      for (const text of value.value) h = murmur3One32(stringHash(text), h);
      return value.value.length ? fmix32(h) : h;
    }
    default: {
      const double = value.type === T.PACKED_FLOAT64_ARRAY;
      const integer =
        value.type === T.VECTOR2I ||
        value.type === T.VECTOR3I ||
        value.type === T.VECTOR4I ||
        value.type === T.RECT2I;
      let h = MURMUR3_SEED;
      for (const n of value.value) h = integer ? murmur3One32(n, h) : realHash(n, h, double);
      if (value.value.length) return fmix32(h);
      return double || value.type === T.PACKED_FLOAT32_ARRAY ? realHash(0, h, double) : h;
    }
  }
}
