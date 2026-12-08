/** `String::rstrip`: `text` without its trailing run of `chars` (`ustring.cpp:4131-4146`). */
export function rstrip(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}
