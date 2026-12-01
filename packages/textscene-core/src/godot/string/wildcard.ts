/**
 * `String::match` and `String::matchn`: a wildcard match (`core/string/ustring.cpp:3524-3551`). `*` takes any
 * run, `?` takes one character that is not a dot, and an empty text or pattern matches nothing.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { simpleUpper } from './simpleUpper';

type SameCharacter = (text: string, wildcard: string) => boolean;

const sameWithCase: SameCharacter = (text, wildcard) => text === wildcard;

const upper = (character: string): number => simpleUpper(character.codePointAt(0)!);

const sameWithoutCase: SameCharacter = (text, wildcard) => upper(text) === upper(wildcard);

function matchesFrom(
  pattern: string[],
  at: number,
  text: string[],
  from: number,
  isSame: SameCharacter
): boolean {
  if (at === pattern.length) return from === text.length;
  const wildcard = pattern[at]!;
  if (wildcard === '*') {
    return (
      matchesFrom(pattern, at + 1, text, from, isSame) ||
      (from < text.length && matchesFrom(pattern, at, text, from + 1, isSame))
    );
  }
  if (from === text.length) return false;
  if (wildcard === '?') return text[from] !== '.' && matchesFrom(pattern, at + 1, text, from + 1, isSame);
  return isSame(text[from]!, wildcard) && matchesFrom(pattern, at + 1, text, from + 1, isSame);
}

function wildcardMatches(text: string, wildcard: string, isSame: SameCharacter): boolean {
  if (text === '' || wildcard === '') return false;
  return matchesFrom([...wildcard], 0, [...text], 0, isSame);
}

export function wildcardMatch(text: string, wildcard: string): boolean {
  return wildcardMatches(text, wildcard, sameWithCase);
}

export function wildcardMatchNoCase(text: string, wildcard: string): boolean {
  return wildcardMatches(text, wildcard, sameWithoutCase);
}
