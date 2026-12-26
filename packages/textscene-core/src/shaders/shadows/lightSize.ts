import { userDataDeclaration } from './userDataDeclaration.js';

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

/** @canonical Declare a light's size in its userData for the shadow pass and the light buffer */
export function lightSizeUserData(size: number): Record<string, unknown> {
  return declaration.userData({ size });
}
