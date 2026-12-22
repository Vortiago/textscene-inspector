import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { isButtonNodeAutowrapped } from '../../../../r3f/controls/native/buttonBase';
import { buttonMinimumSize } from '../button/nativeSolver';
import { ColorPickerButton } from './Component';
import { colorPickerButtonTextureSlots } from './nativeSolver';

controlSolverRegistry.registerMinimumSize('ColorPickerButton', buttonMinimumSize);
controlSolverRegistry.registerTextureSlots('ColorPickerButton', colorPickerButtonTextureSlots);
controlSolverRegistry.registerSizeDependentMinimum('ColorPickerButton', isButtonNodeAutowrapped);

controlComponentRegistry.register({ typeName: 'ColorPickerButton', Component: ColorPickerButton });
