import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import {
  DEFAULT_CANVAS_SHADER,
  CANVAS_GROUP_SHADER,
  CLIP_CHILDREN_SHADER,
} from '../../godot/rendering/defaultCanvasShader';

const godotShader = (code: string, file: string): ShaderText =>
  Object.freeze({ code, file, parameters: Object.freeze({}), textures: Object.freeze({}) });

export const DEFAULT_SHADER = godotShader(DEFAULT_CANVAS_SHADER, "Godot's default canvas shader");
export const CANVAS_GROUP = godotShader(CANVAS_GROUP_SHADER, "Godot's default canvas group shader");
export const CLIP_CHILDREN = godotShader(CLIP_CHILDREN_SHADER, "Godot's default clip children shader");
