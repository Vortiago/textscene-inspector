import { projectRenderingMethod } from '../../parser/projectSettingsParser.js';
import { rendererOf, type Renderer } from '../../shaders/preprocessor/renderingMethod.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';

/** @canonical The renderer of the active scene's project, for a component */
export function useProjectRenderer(): Renderer {
  return rendererOf(projectRenderingMethod(useProjectSettings().settings));
}
