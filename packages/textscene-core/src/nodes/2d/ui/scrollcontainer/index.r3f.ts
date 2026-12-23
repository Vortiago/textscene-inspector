/**
 * Registers the native (WebGL canvas) painter for ScrollContainer and its
 * minimum-size and container-layout solvers. `wrapsChildren` makes the
 * descendants React children, so the painter's clip-plane scope reaches them.
 */

import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { ScrollContainer } from './Component';
import {
  isScrollContainerSizeDependent,
  scrollContainerLayout,
  scrollContainerMinimumSize,
  scrollContainerTextureSlots,
} from './nativeSolver';
import { scrollContainerInternalBackPieces } from './internalBackPieces';

controlComponentRegistry.register({
  typeName: 'ScrollContainer',
  Component: ScrollContainer,
  wrapsChildren: true,
});
controlSolverRegistry.registerMinimumSize('ScrollContainer', scrollContainerMinimumSize);
controlSolverRegistry.registerSizeDependentMinimum('ScrollContainer', isScrollContainerSizeDependent);
// `scroll_container.cpp:625`, `texture_rect.cpp:101`
controlSolverRegistry.registerRemeasure('ScrollContainer', 'afterAnotherWidth');
// `scroll_container.cpp:461`
controlSolverRegistry.registerSortsWhenReady('ScrollContainer');
controlSolverRegistry.registerContainerLayout('ScrollContainer', scrollContainerLayout);
controlSolverRegistry.registerTextureSlots('ScrollContainer', scrollContainerTextureSlots);
controlSolverRegistry.registerInternalBackPieces('ScrollContainer', scrollContainerInternalBackPieces);
