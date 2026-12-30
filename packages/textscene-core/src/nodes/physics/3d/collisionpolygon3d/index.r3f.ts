import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { CollisionPolygon3D } from './Component';

// Its collision gizmo is no runtime output (ADR-0008).
nodeComponentRegistry.register({
  typeName: 'CollisionPolygon3D',
  Component: CollisionPolygon3D,
  renderIntent: 'transform-only',
});
