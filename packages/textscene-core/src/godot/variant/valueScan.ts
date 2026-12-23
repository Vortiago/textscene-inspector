/** Carried across the lines of a value, so each line scans once. */
export interface ValueScanState {
  inString: boolean;
  /** A `(` counts too: a nested `Object(…)` ends on a later line. */
  depth: number; // variant_parser.cpp:2234
}

export const INITIAL_SCAN_STATE: ValueScanState = { inString: false, depth: 0 };

/**
 * Advances the scan over `chunk` alone. A `\n` changes neither field, so a line scans without it.
 * @canonical scan a stored value for its open strings and brackets, chunk by chunk
 */
export function scanValueChunk(chunk: string, state: ValueScanState): ValueScanState {
  let { inString, depth } = state;
  for (let i = 0; i < chunk.length; i++) {
    const c = chunk[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '[' || c === '{' || c === '(') depth++;
    else if (c === ']' || c === '}' || c === ')') depth--;
  }
  return { inString, depth };
}

/** @canonical whether a scanned value goes on past the text so far */
export function isIncompleteState(state: ValueScanState): boolean {
  return state.inString || state.depth > 0;
}

// variant_parser.cpp:214
/**
 * `inString` is the state at the line start.
 * @canonical a line of a Godot text file without its comment
 */
export function stripLineComment(line: string, inString = false): string {
  // Almost no line holds a `;`, and the loop below costs about 28% of the parse time.
  if (!line.includes(';')) return line;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === ';') return line.slice(0, i);
  }
  return line;
}

/** @canonical text over several lines of a Godot text file without its comments */
export function withoutComments(text: string): string {
  if (!text.includes(';')) return text;
  let state = INITIAL_SCAN_STATE;
  return text
    .split('\n')
    .map((part) => {
      const code = stripLineComment(part, state.inString);
      state = scanValueChunk(code, state);
      return code;
    })
    .join('\n');
}
