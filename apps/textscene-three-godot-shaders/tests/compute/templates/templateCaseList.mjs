import * as api from '../../../dist/index.js';
import { INVENTORY_FILES } from './inventoryFiles.mjs';
import { templateCases } from './templateCases.mjs';

/** The template cases as the built package compiles them, for the Godot recorder. */
export const COMPUTE_CASES = templateCases(api, INVENTORY_FILES);
