import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { LineEdit } from './Component';
import { readsStretchedSize } from './fitIconMinimum';
import { lineEditMinimumSize, lineEditTextureSlots } from './nativeSolver';

controlComponentRegistry.register({ typeName: 'LineEdit', Component: LineEdit });
controlSolverRegistry.registerMinimumSize('LineEdit', lineEditMinimumSize);
controlSolverRegistry.registerSizeDependentMinimum('LineEdit', readsStretchedSize);
controlSolverRegistry.registerRemeasure('LineEdit', 'whenAsked');
controlSolverRegistry.registerTextureSlots('LineEdit', lineEditTextureSlots);
