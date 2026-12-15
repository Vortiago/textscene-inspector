import { TEMPLATE_FILES } from '../../../../../packages/textscene-core/src/shaders/template/templateFiles.generated.ts';
import { FSR_TEMPLATE_FILES } from './fsrTemplateFiles.generated.mjs';

/** The module's templates and the FSR ones it leaves out, in path order. */
export const INVENTORY_FILES = Object.fromEntries(
  Object.entries({ ...TEMPLATE_FILES, ...FSR_TEMPLATE_FILES }).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  )
);
