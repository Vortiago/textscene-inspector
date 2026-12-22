/**
 * `String::rstrip`: `text` without its trailing run of `chars` (`ustring.cpp:4131-4146`).
 * @canonical Trim a trailing run of characters, without a backtracking regex
 */
export function rstrip(text: string, chars: string): string {
  const stripped = new Set(Array.from(chars, (char) => char.codePointAt(0)));
  let end = text.length;
  while (end > 0) {
    // Godot compares code points, so a surrogate pair is stripped whole or kept.
    const pair = end > 1 ? text.codePointAt(end - 2)! : 0;
    const isPair = pair > 0xffff;
    if (!stripped.has(isPair ? pair : text.charCodeAt(end - 1))) break;
    end -= isPair ? 2 : 1;
  }
  return text.slice(0, end);
}
