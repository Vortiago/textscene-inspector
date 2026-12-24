import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { Camera3D } from '../../camera3d/Component';

nodeComponentRegistry.register({ typeName: 'XRCamera3D', Component: Camera3D });
