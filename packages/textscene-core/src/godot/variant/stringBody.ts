import { strToVar } from './strToVar.js';
import { VARIANT_TYPE } from './variantType.js';

/**
 * `body`'s text, decoded as the tokenizer reads a string from a file. Text Godot refuses stays as written.
 *
 * @canonical Decode the escapes in a string literal's body
 */
export function decodeStringBody(body: string): string {
  if (!body.includes('\\')) return body;
  const read = strToVar(`"${escapeBareQuotes(body)}"`);
  return read.type === VARIANT_TYPE.STRING ? read.value : body;
}

/** `text` with each quote no backslash escapes escaped, so the tokenizer reads it whole as one string. */
function escapeBareQuotes(text: string): string {
  if (!text.includes('"')) return text;
  let escaped = '';
  let backslashes = 0;
  for (const c of text) {
    if (c === '"' && backslashes % 2 === 0) escaped += '\\';
    escaped += c;
    backslashes = c === '\\' ? backslashes + 1 : 0;
  }
  return escaped;
}
