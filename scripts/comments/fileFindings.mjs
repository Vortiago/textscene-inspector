import { paramNameFindings } from './paramNames.mjs';
import { staleNameFindings } from './staleNames.mjs';

const keyOf = ({ line, message }) => `${line}\n${message}`;

/** A file without a text in some base is new to that base, so nothing in it went stale there. */
function staleInEveryBase(path, headText, baseTexts) {
  if (baseTexts.length === 0 || baseTexts.includes(undefined)) return [];
  const [first, ...rest] = baseTexts.map((baseText) => staleNameFindings(path, baseText, headText));
  const keptKeys = rest.map((findings) => new Set(findings.map(keyOf)));
  return first.filter((finding) => keptKeys.every((keys) => keys.has(keyOf(finding))));
}

/** A comment naming code removed since every base, and a `@param` naming no parameter, anywhere. */
export function fileFindings(path, headText, baseTexts) {
  return [...staleInEveryBase(path, headText, baseTexts), ...paramNameFindings(path, headText)];
}
