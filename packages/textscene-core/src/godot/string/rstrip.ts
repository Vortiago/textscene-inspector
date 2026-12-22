/**
 * `String::rstrip`: `text` without its trailing run of `chars` (`ustring.cpp:4131-4146`).
 * @canonical Trim a trailing run of characters, without a backtracking regex
 */
export function rstrip(text: string, chars: string): string {
  // A Set of a string holds its code points, so half a surrogate pair never matches a listed character.
  const stripped = new Set(chars);
  let end = text.length;
  while (end > 0) {
    // Godot compares code points, so a surrogate pair is stripped whole or kept.
    const start = end > 1 && text.codePointAt(end - 2)! > 0xffff ? end - 2 : end - 1;
    if (!stripped.has(text.slice(start, end))) break;
    end = start;
  }
  return text.slice(0, end);
}
