/** `text` without its trailing run of `chars`. A loop: a `/[…]+$/` regex backtracks quadratically. */
export function withoutTrailing(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}
