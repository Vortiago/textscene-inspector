import { userDataDeclaration } from '../../shaders/shadows/userDataDeclaration.js';

/** The specular amount a light carries to the writer. */
interface LightSpecularDeclaration {
  amount: number;
}

const declaration = userDataDeclaration<LightSpecularDeclaration>(
  'godotLightSpecular',
  ({ amount }) => typeof amount === 'number'
);

/** The light's declaration, or null for a light that made none, such as a GLB light. */
export const readLightSpecularDeclaration = declaration.read;

/** The `userData` entry that declares a light's specular amount, to merge into its `userData`. */
export function lightSpecularUserData(amount: number): Record<string, unknown> {
  return declaration.userData({ amount });
}
