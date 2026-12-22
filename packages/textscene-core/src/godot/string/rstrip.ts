/**
 * `String::rstrip`: `text` without its trailing run of `chars` (`ustring.cpp:4131-4146`).
 * @canonical Trim a trailing run of characters, without a backtracking regex
 */
export function rstrip(text: string, chars: string): string {
  const stripped = new Set(chars);
  let end = text.length;
  while (end > 0) {
    // Godot compares code points, so a surrogate pair is stripped whole or kept.
    const last = [...text.slice(Math.max(0, end - 2), end)].at(-1)!;
    if (!stripped.has(last)) break;
    end -= last.length;
  }
  return text.slice(0, end);
}
