import * as api from '../../../dist/index.js';
import { TEMPLATE_FILES } from '../../../../../packages/textscene-core/src/shaders/template/templateFiles.generated.ts';
import { templateCases } from './templateCases.mjs';

/** The template cases as the built package compiles them, for the Godot recorder. */
export const COMPUTE_CASES = templateCases(api, TEMPLATE_FILES);
