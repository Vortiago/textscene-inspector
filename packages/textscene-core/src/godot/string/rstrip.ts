/**
 * `String::rstrip`: `text` without its trailing run of `chars` (`ustring.cpp:4131-4146`).
 * @canonical Trim a trailing run of characters, without a backtracking regex
 */
export function rstrip(text: string, chars: string): string {
  const stripped = new Set(chars);
  let end = text.length;
  while (end > 0 && stripped.has(text[end - 1]!)) end--;
  return text.slice(0, end);
}
