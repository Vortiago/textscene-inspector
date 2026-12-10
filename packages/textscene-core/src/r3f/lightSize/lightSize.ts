import { userDataDeclaration } from '../../shaders/shadows/userDataDeclaration.js';

/** The size a light carries to the writer. */
interface LightSizeDeclaration {
  size: number;
}

const declaration = userDataDeclaration<LightSizeDeclaration>(
  'godotLightSize',
  ({ size }) => typeof size === 'number'
);

/** The light's declaration, or null for a light that made none, such as a GLB light. */
export const readLightSizeDeclaration = declaration.read;

/** The `userData` entry that declares a light's size, to merge into its `userData`. */
export function lightSizeUserData(size: number): Record<string, unknown> {
  return declaration.userData({ size });
}
