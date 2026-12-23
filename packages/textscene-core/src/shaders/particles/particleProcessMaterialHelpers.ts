/**
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

export function noiseFunctions(): string {
  let code = '';
  code += '// Functions for 3D noise / turbulence.\n';
  code += 'vec4 grad(vec4 p) {\n';
  code += '\tp = fract(vec4(\n';
  code += '\t\t\tdot(p, vec4(0.143081, 0.001724, 0.280166, 0.262771)),\n';
  code += '\t\t\tdot(p, vec4(0.645401, -0.047791, -0.146698, 0.595016)),\n';
  code += '\t\t\tdot(p, vec4(-0.499665, -0.095734, 0.425674, -0.207367)),\n';
  code += '\t\t\tdot(p, vec4(-0.013596, -0.848588, 0.423736, 0.17044))));\n';
  code += '\treturn fract((p.xyzw * p.yzwx) * 2365.952041) * 2.0 - 1.0;\n';
  code += '}\n\n';

  code += 'float noise(vec4 coord) {\n';
  code += '\t// Domain rotation to improve the look of XYZ slices + animation patterns.\n';
  code += '\tcoord = vec4(\n';
  code += '\t\t\tcoord.xyz + dot(coord, vec4(vec3(-0.1666667), -0.5)),\n';
  code += '\t\t\tdot(coord, vec4(0.5)));\n\n';
  code += '\tvec4 base = floor(coord), delta = coord - base;\n\n';
  code +=
    '\tvec4 grad_0000 = grad(base + vec4(0.0, 0.0, 0.0, 0.0)), grad_1000 = grad(base + vec4(1.0, 0.0, 0.0, 0.0));\n';
  code +=
    '\tvec4 grad_0100 = grad(base + vec4(0.0, 1.0, 0.0, 0.0)), grad_1100 = grad(base + vec4(1.0, 1.0, 0.0, 0.0));\n';
  code +=
    '\tvec4 grad_0010 = grad(base + vec4(0.0, 0.0, 1.0, 0.0)), grad_1010 = grad(base + vec4(1.0, 0.0, 1.0, 0.0));\n';
  code +=
    '\tvec4 grad_0110 = grad(base + vec4(0.0, 1.0, 1.0, 0.0)), grad_1110 = grad(base + vec4(1.0, 1.0, 1.0, 0.0));\n';
  code +=
    '\tvec4 grad_0001 = grad(base + vec4(0.0, 0.0, 0.0, 1.0)), grad_1001 = grad(base + vec4(1.0, 0.0, 0.0, 1.0));\n';
  code +=
    '\tvec4 grad_0101 = grad(base + vec4(0.0, 1.0, 0.0, 1.0)), grad_1101 = grad(base + vec4(1.0, 1.0, 0.0, 1.0));\n';
  code +=
    '\tvec4 grad_0011 = grad(base + vec4(0.0, 0.0, 1.0, 1.0)), grad_1011 = grad(base + vec4(1.0, 0.0, 1.0, 1.0));\n';
  code +=
    '\tvec4 grad_0111 = grad(base + vec4(0.0, 1.0, 1.0, 1.0)), grad_1111 = grad(base + vec4(1.0, 1.0, 1.0, 1.0));\n\n';
  code += '\tvec4 result_0123 = vec4(\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 0.0, 0.0, 0.0), grad_0000), dot(delta - vec4(1.0, 0.0, 0.0, 0.0), grad_1000),\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 1.0, 0.0, 0.0), grad_0100), dot(delta - vec4(1.0, 1.0, 0.0, 0.0), grad_1100));\n';
  code += '\tvec4 result_4567 = vec4(\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 0.0, 1.0, 0.0), grad_0010), dot(delta - vec4(1.0, 0.0, 1.0, 0.0), grad_1010),\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 1.0, 1.0, 0.0), grad_0110), dot(delta - vec4(1.0, 1.0, 1.0, 0.0), grad_1110));\n';
  code += '\tvec4 result_89AB = vec4(\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 0.0, 0.0, 1.0), grad_0001), dot(delta - vec4(1.0, 0.0, 0.0, 1.0), grad_1001),\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 1.0, 0.0, 1.0), grad_0101), dot(delta - vec4(1.0, 1.0, 0.0, 1.0), grad_1101));\n';
  code += '\tvec4 result_CDEF = vec4(\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 0.0, 1.0, 1.0), grad_0011), dot(delta - vec4(1.0, 0.0, 1.0, 1.0), grad_1011),\n';
  code +=
    '\t\t\tdot(delta - vec4(0.0, 1.0, 1.0, 1.0), grad_0111), dot(delta - vec4(1.0, 1.0, 1.0, 1.0), grad_1111));\n\n';
  code += '\tvec4 fade = delta * delta * delta * (10.0 + delta * (-15.0 + delta * 6.0));\n';
  code +=
    '\tvec4 result_W0 = mix(result_0123, result_89AB, fade.w), result_W1 = mix(result_4567, result_CDEF, fade.w);\n';
  code += '\tvec4 result_WZ = mix(result_W0, result_W1, fade.z);\n';
  code += '\tvec2 result_WZY = mix(result_WZ.xy, result_WZ.zw, fade.y);\n';
  code += '\treturn mix(result_WZY.x, result_WZY.y, fade.x);\n';
  code += '}\n\n';

  code += '// Curl 3D and three-noise function with friendly permission by Isaac Cohen.\n';
  code += '// Modified to accept 4D noise.\n';
  code += 'vec3 noise_3x(vec4 p) {\n';
  code += '\tfloat s = noise(p);\n';
  code += '\tfloat s1 = noise(p + vec4(vec3(0.0), 1.7320508 * 2048.333333));\n';
  code += '\tfloat s2 = noise(p - vec4(vec3(0.0), 1.7320508 * 2048.333333));\n';
  code += '\tvec3 c = vec3(s, s1, s2);\n';
  code += '\treturn c;\n';
  code += '}\n\n';

  code += 'vec3 curl_3d(vec4 p, float c) {\n';
  code += '\tfloat epsilon = 0.001 + c;\n';
  code += '\tvec4 dx = vec4(epsilon, 0.0, 0.0, 0.0);\n';
  code += '\tvec4 dy = vec4(0.0, epsilon, 0.0, 0.0);\n';
  code += '\tvec4 dz = vec4(0.0, 0.0, epsilon, 0.0);\n';
  code += '\tvec3 x0 = noise_3x(p - dx).xyz;\n';
  code += '\tvec3 x1 = noise_3x(p + dx).xyz;\n';
  code += '\tvec3 y0 = noise_3x(p - dy).xyz;\n';
  code += '\tvec3 y1 = noise_3x(p + dy).xyz;\n';
  code += '\tvec3 z0 = noise_3x(p - dz).xyz;\n';
  code += '\tvec3 z1 = noise_3x(p + dz).xyz;\n';
  code += '\tfloat x = (y1.z - y0.z) - (z1.y - z0.y);\n';
  code += '\tfloat y = (z1.x - z0.x) - (x1.z - x0.z);\n';
  code += '\tfloat z = (x1.y - x0.y) - (y1.x - y0.x);\n';
  code += '\treturn normalize(vec3(x, y, z));\n';
  code += '}\n\n';

  code += 'vec3 get_noise_direction(vec3 pos) {\n';
  code += '\tfloat adj_contrast = max((turbulence_noise_strength - 1.0), 0.0) * 70.0;\n';
  code += '\tvec4 noise_time = TIME * vec4(turbulence_noise_speed, turbulence_noise_speed_random);\n';
  code += '\tvec4 noise_pos = vec4(pos * turbulence_noise_scale, 0.0);\n';
  code += '\tvec3 noise_direction = curl_3d(noise_pos + noise_time, adj_contrast);\n';
  code +=
    '\tnoise_direction = mix(0.9 * noise_direction, noise_direction, turbulence_noise_strength - 9.0);\n';
  code += '\treturn noise_direction;\n';
  code += '}\n\n';
  return code;
}

export function commonFunctions(): string {
  let code = '';
  code += 'vec3 normalize_or_else(vec3 _in, const vec3 _else) {\n';
  code += '\tif (_in == vec3(0.0)) {\n';
  code += '\t\treturn _else;\n';
  code += '\t}\n';
  code += '\treturn normalize(_in);\n';
  code += '}\n\n';

  code += 'vec4 rotate_hue(vec4 current_color, float hue_rot_angle) {\n';
  code += '\tfloat hue_rot_c = cos(hue_rot_angle);\n';
  code += '\tfloat hue_rot_s = sin(hue_rot_angle);\n';
  code += '\tmat4 hue_rot_mat =\n';
  code += '\t\t\tmat4(vec4(0.299, 0.587, 0.114, 0.0),\n';
  code += '\t\t\t\t\tvec4(0.299, 0.587, 0.114, 0.0),\n';
  code += '\t\t\t\t\tvec4(0.299, 0.587, 0.114, 0.0),\n';
  code += '\t\t\t\t\tvec4(0.000, 0.000, 0.000, 1.0)) +\n';
  code += '\t\t\tmat4(vec4(0.701, -0.587, -0.114, 0.0),\n';
  code += '\t\t\t\t\tvec4(-0.299, 0.413, -0.114, 0.0),\n';
  code += '\t\t\t\t\tvec4(-0.300, -0.588, 0.886, 0.0),\n';
  code += '\t\t\t\t\tvec4(0.000, 0.000, 0.000, 0.0)) *\n';
  code += '\t\t\t\t\thue_rot_c +\n';
  code += '\t\t\tmat4(vec4(0.168, 0.330, -0.497, 0.0),\n';
  code += '\t\t\t\t\tvec4(-0.328, 0.035, 0.292, 0.0),\n';
  code += '\t\t\t\t\tvec4(1.250, -1.050, -0.203, 0.0),\n';
  code += '\t\t\t\t\tvec4(0.000, 0.000, 0.000, 0.0)) *\n';
  code += '\t\t\t\t\thue_rot_s;\n';
  code += '\treturn hue_rot_mat * current_color;\n';
  code += '}\n\n';

  code += 'float rand_from_seed(inout uint seed) {\n';
  code += '\tint k;\n';
  code += '\tint s = int(seed);\n';
  code += '\tif (s == 0) {\n';
  code += '\t\ts = 305420679;\n';
  code += '\t}\n';
  code += '\tk = s / 127773;\n';
  code += '\ts = 16807 * (s - k * 127773) - 2836 * k;\n';
  code += '\tif (s < 0) {\n';
  code += '\t\ts += 2147483647;\n';
  code += '\t}\n';
  code += '\tseed = uint(s);\n';
  code += '\treturn float(seed % uint(65536)) / 65535.0;\n';
  code += '}\n\n';

  code += 'float rand_from_seed_m1_p1(inout uint seed) {\n';
  code += '\treturn rand_from_seed(seed) * 2.0 - 1.0;\n';
  code += '}\n\n';

  code += 'uint hash(uint x) {\n';
  code += '\tx = ((x >> uint(16)) ^ x) * uint(73244475);\n';
  code += '\tx = ((x >> uint(16)) ^ x) * uint(73244475);\n';
  code += '\tx = (x >> uint(16)) ^ x;\n';
  code += '\treturn x;\n';
  code += '}\n\n';
  return code;
}
