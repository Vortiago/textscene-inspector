/** Tree registration: the native (WebGL canvas) painter. No solver, since Tree overrides no `get_minimum_size` (`nativeSolver.ts`). */

import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { Tree } from './Component';

// `wrapsChildren`: the clip reaches the subtree only as React children.
controlComponentRegistry.register({ typeName: 'Tree', Component: Tree, wrapsChildren: true });
