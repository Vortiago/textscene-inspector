import { pathToFileURL } from 'node:url';

const grid = Array.from({ length: 100 }, (_, i) => ({ i, x: i % 10, y: Math.floor(i / 10) }));

const meshResources = `[sub_resource type="BoxMesh" id="Box"]
size = Vector3(0.3, 0.3, 0.3)

[sub_resource type="Shader" id="Paint"]
code = "shader_type spatial;
uniform float tint;
void vertex() { VERTEX.z += tint * 0.25; }
void fragment() { ALBEDO = vec3(tint, 0.5, 0.8); }
"`;

const spriteResources = `[ext_resource type="Texture2D" path="res://textures/sprite2d-marker.png" id="Marker"]

[sub_resource type="Shader" id="Paint"]
code = "shader_type canvas_item;
uniform float tint;
void fragment() { COLOR.r *= tint; }
"`;

const world = `[node name="Boxes" type="Node3D"]

[node name="Sun" type="DirectionalLight3D" parent="."]
shadow_enabled = true
directional_shadow_max_distance = 32.0`;

function material({ i }) {
  return `[sub_resource type="ShaderMaterial" id="Shade${i}"]
shader = SubResource("Paint")
shader_parameter/tint = ${(i / grid.length).toFixed(2)}`;
}

function mesh({ i, x, y }) {
  // The editor camera sees seven columns and rows. The other boxes still take part in culling.
  const column = x < 7 ? (x - 3) / 2.5 : x + 10;
  const row = y < 7 ? (y - 3) / 2.5 : y + 10;
  return `[node name="Box${i}" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${column}, ${row}, 0)
mesh = SubResource("Box")
material_override = SubResource("Shade${i}")`;
}

function sprite({ i, x, y }) {
  return `[node name="Sprite${i}" type="Sprite2D" parent="."]
position = Vector2(${30 + x * 60}, ${30 + y * 60})
texture = ExtResource("Marker")
material = SubResource("Shade${i}")`;
}

export function passScene(name) {
  if (name !== 'meshes' && name !== 'sprites') throw new Error(`Expected meshes or sprites, got ${name}`);
  const spatial = name === 'meshes';
  return (
    [
      '[gd_scene format=3]',
      spatial ? meshResources : spriteResources,
      ...grid.map(material),
      spatial ? world : '[node name="Sprites" type="Node2D"]',
      ...grid.map(spatial ? mesh : sprite),
    ].join('\n\n') + '\n'
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(passScene(process.argv[2]));
