import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseOpenXRBindingModifierEditor } from './parser';

const openXRBindingModifierEditorRegistration: NodeTypeRegistration = {
  typeName: 'OpenXRBindingModifierEditor',
  parser: parseOpenXRBindingModifierEditor,
};

nodeRegistry.register(openXRBindingModifierEditorRegistration);
