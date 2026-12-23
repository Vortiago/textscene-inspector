import { describe, expect, it } from 'vitest';
import { readAssignmentName } from './assignmentName.js';

describe('readAssignmentName', () => {
  it('reads a name and suffix followed by a comment and delimiter', () => {
    const source = '"shape=lift"suffix ; comment\n= 0.5';
    const expected = {
      key: 'shape=liftsuffix',
      keyEnd: source.indexOf(' ;'),
      afterEquals: source.lastIndexOf('=') + 1,
      godotLine: 5,
    };
    expect(readAssignmentName(source, 0, 4)).toEqual(expected);
  });

  it('reports a malformed escape on the line that contains it', () => {
    expect(readAssignmentName('"shape\n\\u12XX" = 1', 0, 3)).toMatchObject({
      error: 'Malformed hex constant in string',
      godotLine: 4,
    });
  });

  it('ends at EOF when a trailing comment has no delimiter', () => {
    const source = '"lift" ; comment';
    expect(readAssignmentName(source, 0, 1)).toEqual({ stoppedAt: source.length });
  });
});
