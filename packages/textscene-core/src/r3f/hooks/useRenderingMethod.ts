import { projectRenderingMethod } from '../../parser/projectSettingsParser.js';
import type { RenderingMethod } from '../../shaders/preprocessor/renderingMethod.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';

/** @canonical The rendering method of the active scene's project, for a component */
export function useRenderingMethod(): RenderingMethod {
  return projectRenderingMethod(useProjectSettings().settings);
}
