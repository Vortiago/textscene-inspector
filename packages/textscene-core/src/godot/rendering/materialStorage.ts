/** The datatype of a value, its own type and not the uniform's (`material_storage.cpp:1873-1909`). */
export const MATERIAL_STORAGE_DATATYPE_OF_VALUE = {
  BOOL: 'bool',
  INT: 'int',
  FLOAT: 'float',
  VECTOR2: 'vec2',
  VECTOR2I: 'ivec2',
  RECT2: 'vec4',
  RECT2I: 'ivec4',
  VECTOR3: 'vec3',
  VECTOR3I: 'ivec3',
  VECTOR4: 'vec4',
  VECTOR4I: 'ivec4',
  PLANE: 'vec4',
  QUATERNION: 'vec4',
  COLOR: 'vec4',
} as const;
