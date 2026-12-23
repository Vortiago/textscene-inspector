/**
 * The two bodies Godot's text writer gives a `PackedByteArray`: base64, or the element list it
 * writes only for a file whose every byte array holds 64 bytes or fewer
 * (`resource_format_text.cpp:1724-1732`).
 */

import { narrowFloatToInt32, parseGodotInt } from './intReader.js';
import { toUint8 } from './intWidth.js';
import { matchedFloat } from './number.js';
import { dropTrailingComma, literalText, STRING_LITERAL_RE } from '../string/string.js';
import { arrayLiteralBody, packedArrayLiteral } from './variantParser.js';

const PACKED_BYTE_ARRAY_RE = packedArrayLiteral('PackedByteArray');
const QUOTED_BASE64_RE = /^"([A-Za-z0-9+/]*={0,2})"$/;

type ByteArrayLiteral = { fault: 'not-a-literal' } | { fault: 'invalid-base64' | null; body: string };

// A fault fails the whole file (variant_parser.cpp:618-622). An array converts (variant.cpp:772-778).
export function readPackedByteArrayLiteral(value: string): ByteArrayLiteral {
  const trimmed = value.trim();
  const match = PACKED_BYTE_ARRAY_RE.exec(trimmed);
  if (!match) return readConvertedArray(trimmed);
  const body = match[1]!.trim();
  if (body.startsWith('"') && !QUOTED_BASE64_RE.test(body)) {
    return { fault: 'invalid-base64', body };
  }
  return { fault: null, body };
}

// Only brackets allow a trailing comma (variant_parser.cpp:562-571). A quoted element is no base64 body.
function readConvertedArray(value: string): ByteArrayLiteral {
  const body = arrayLiteralBody(value)?.trim();
  if (body === undefined || body.startsWith('"')) return { fault: 'not-a-literal' };
  return { fault: null, body: dropTrailingComma(body.split(',')).join(',') };
}

/**
 * The bytes between a `PackedByteArray(…)`'s parentheses. Each listed element is an int Variant
 * narrowed by `(uint8_t)` (`variant_parser.cpp:650`, `variant.h:442`), so -1 stores 255. Null for
 * a body Godot's reader refuses, which fails the whole resource.
 */
export function parsePackedByteArrayBody(body: string): Uint8Array | null {
  const trimmed = body.trim();
  if (STRING_LITERAL_RE.exec(trimmed)) return base64OrNull(literalText(trimmed));
  if (trimmed === '') return new Uint8Array(0);
  const elements = trimmed.split(',');
  const bytes = new Uint8Array(elements.length);
  for (let i = 0; i < elements.length; i++) {
    const byte = storedByte(elements[i]!);
    if (byte === null) return null;
    bytes[i] = byte;
  }
  return bytes;
}

/** The byte an element stores, or null for no number. A FLOAT past a byte goes through int32 on x86_64. */
function storedByte(element: string): number | null {
  const byte = parseGodotInt(element, 'uint8');
  return Number.isNaN(byte) ? toUint8(narrowFloatToInt32(matchedFloat(element))) : byte;
}

function base64OrNull(base64: string): Uint8Array | null {
  try {
    return decodeBase64Bytes(base64);
  } catch {
    return null;
  }
}

/**
 * The bytes a base64 body holds. Throws on text that is no base64. A plain loop into a
 * preallocated array, not `Uint8Array.from` with a mapper: that calls the mapper per character,
 * over 20 times slower on a 4 MB payload.
 */
export function decodeBase64Bytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The bytes a base64url body holds (RFC 4648 section 5), which a generated module writes. */
export function decodeBase64UrlBytes(base64url: string): Uint8Array<ArrayBuffer> {
  return decodeBase64Bytes(base64url.replaceAll('-', '+').replaceAll('_', '/'));
}
