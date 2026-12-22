import { isEngineTestInput } from '../godot-ref/engineTestInputs.mjs';

/** The files that define the CI run, its image or what it installs. No import of a test names them. */
const RUN_DEFINITION =
  /^(?:\.github\/(?:workflows\/ci\.yml$|actions\/|ci-image\/)|pnpm-lock\.yaml$|package\.json$)/;

/** True for a path the real-Godot tests read or run through. */
export const reachesGodotTests = (path) => RUN_DEFINITION.test(path) || isEngineTestInput(path);
