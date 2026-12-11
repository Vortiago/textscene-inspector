import { userDataDeclaration } from '../../shaders/shadows/userDataDeclaration.js';

/** The bake mode a light carries to the writer. */
interface LightBakeModeDeclaration {
  bakeMode: number;
}

const declaration = userDataDeclaration<LightBakeModeDeclaration>(
  'godotLightBakeMode',
  ({ bakeMode }) => typeof bakeMode === 'number'
);

/** The light's declaration, or null for a light that made none, such as a GLB light. */
export const readLightBakeModeDeclaration = declaration.read;

/** The `userData` entry that declares a light's `light_bake_mode`, to merge into its `userData`. */
export function lightBakeModeUserData(bakeMode: number): Record<string, unknown> {
  return declaration.userData({ bakeMode });
}
