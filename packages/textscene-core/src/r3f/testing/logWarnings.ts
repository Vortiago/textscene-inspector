import { setLogAdapter } from '@textscene/utils/logger';

/** The messages `run` logs at warn level. The logger has no adapter again afterwards. */
export function warningsOf(run: () => void): string[] {
  const warnings = collectWarnings();
  try {
    run();
  } finally {
    setLogAdapter(null);
  }
  return warnings;
}

/** `warningsOf` for a `run` that waits. */
export async function warningsWhile(run: () => Promise<unknown>): Promise<string[]> {
  const warnings = collectWarnings();
  try {
    await run();
  } finally {
    setLogAdapter(null);
  }
  return warnings;
}

function collectWarnings(): string[] {
  const warnings: string[] = [];
  const ignore = () => {};
  setLogAdapter({
    trace: ignore,
    debug: ignore,
    info: ignore,
    error: ignore,
    warn: (message) => {
      warnings.push(message);
    },
  });
  return warnings;
}
