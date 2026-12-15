import { TEMPLATE_FILES } from '../../../../../packages/textscene-core/src/shaders/template/templateFiles.generated.ts';
import { fsrTemplateFiles } from '../../../../../scripts/godot-templates/templateFiles.mjs';
import { godotSourceDir } from '../../../../../scripts/godotSource.mjs';

/** The module's templates and the FSR ones it leaves out, read from Godot's source, in path order. */
export const INVENTORY_FILES = Object.fromEntries(
  Object.entries({ ...TEMPLATE_FILES, ...fsrTemplateFiles(godotSourceDir([])) }).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  )
);
