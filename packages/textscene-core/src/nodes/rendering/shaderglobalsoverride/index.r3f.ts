import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { ShaderGlobalsOverride } from './Component';

nodeComponentRegistry.register({
  typeName: 'ShaderGlobalsOverride',
  Component: ShaderGlobalsOverride,
  container: true,
  renderIntent: 'transform-only',
});
