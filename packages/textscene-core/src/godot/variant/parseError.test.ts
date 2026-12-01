import { describe, expect, it } from 'vitest';
import { ERROR_NAMES, GodotError, ParseError, refusalOf } from './parseError';

describe('ParseError', () => {
  it('stops with ERR_PARSE_ERROR when no code is given', () => {
    expect(new ParseError("Expected ']'").code).toBe(GodotError.ParseError);
  });

  it('keeps the code it is given', () => {
    expect(new ParseError('Unexpected EOF', GodotError.FileCorrupt).code).toBe('ERR_FILE_CORRUPT');
  });

  it("keeps Godot's message", () => {
    expect(new ParseError("Expected ']'").message).toBe("Expected ']'");
  });
});

describe('ERROR_NAMES', () => {
  it('names each code as error_list.cpp prints it', () => {
    expect(ERROR_NAMES[GodotError.ParseError]).toBe('Parse error');
    expect(ERROR_NAMES[GodotError.FileCorrupt]).toBe('File corrupt');
  });
});

describe('refusalOf', () => {
  it('keeps a parse error as it is', () => {
    const error = new ParseError('Expected value');
    expect(refusalOf(error)).toBe(error);
  });

  it('refuses a stack overflow as too deep', () => {
    expect(refusalOf(new RangeError('Maximum call stack size exceeded')).message).toBe('Nesting too deep');
  });

  it("refuses Firefox's stack overflow, an InternalError, as too deep", () => {
    const overflow = Object.assign(new Error('too much recursion'), { name: 'InternalError' });
    expect(refusalOf(overflow).message).toBe('Nesting too deep');
  });

  it('rethrows any other InternalError', () => {
    const tooLarge = Object.assign(new Error('allocation size overflow'), { name: 'InternalError' });
    expect(() => refusalOf(tooLarge)).toThrow('allocation size overflow');
  });

  it('rethrows any other error', () => {
    expect(() => refusalOf(new RangeError('Invalid array length'))).toThrow('Invalid array length');
  });
});
