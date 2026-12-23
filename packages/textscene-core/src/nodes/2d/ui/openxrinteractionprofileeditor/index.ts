import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseOpenXRInteractionProfileEditor } from './parser';

const openXRInteractionProfileEditorRegistration: NodeTypeRegistration = {
  typeName: 'OpenXRInteractionProfileEditor',
  parser: parseOpenXRInteractionProfileEditor,
};

nodeRegistry.register(openXRInteractionProfileEditorRegistration);
