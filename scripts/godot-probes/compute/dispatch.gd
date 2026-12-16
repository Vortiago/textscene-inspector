extends SceneTree

# Imports each case's compute file or compiles its raw stage, dispatches it on a local
# RenderingDevice and prints one `CASE <json>` line with Godot's verdict and every resource's bytes.

const STORAGE_BUFFER := "storage buffer"
const UNIFORM_BUFFER := "uniform buffer"
const IMAGE := "image"
const SAMPLED_TEXTURE := "sampled texture"
const TEXTURE := "texture"
const SAMPLER := "sampler"

# One triangle that covers the framebuffer, so every sample of every texel is shaded.
const FILL_VERTEX := """#version 450
void main() {
	vec2 corner = vec2((gl_VertexIndex << 1) & 2, gl_VertexIndex & 2);
	gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
"""

# gl_SampleID makes the draw run once per sample; the case's words lie texel by texel, samples in turn.
const FILL_FRAGMENT := """#version 450
layout(set = 0, binding = 0, std430) readonly buffer Words { uint words[]; } source;
layout(push_constant, std430) uniform Params { int width; int samples; int height; int layer; } params;
#ifndef DEPTH
layout(location = 0) out COLOUR colour;
#endif
uint word(uint first, uint channel) {
	return channel < CHANNELS ? source.words[first + channel] : 0u;
}
void main() {
	uint row = uint(params.layer * params.height) + uint(gl_FragCoord.y);
	uint texel = row * uint(params.width) + uint(gl_FragCoord.x);
	uint first = (texel * uint(params.samples) + uint(gl_SampleID)) * CHANNELS;
#ifdef DEPTH
	gl_FragDepth = uintBitsToFloat(word(first, 0u));
#else
	colour = COLOUR(
		CONVERT(word(first, 0u)), CONVERT(word(first, 1u)), CONVERT(word(first, 2u)), CONVERT(word(first, 3u))
	);
#endif
}
"""

# The colour type a draw writes and the conversion of a word, by the encoding of a 32-bit format.
const FILL_COLOURS := {
	"SFLOAT": ["vec4", "uintBitsToFloat"],
	"UINT": ["uvec4", ""],
	"SINT": ["ivec4", "int"],
}

const SAMPLE_COUNTS := {
	2: RenderingDevice.TEXTURE_SAMPLES_2,
	4: RenderingDevice.TEXTURE_SAMPLES_4,
	8: RenderingDevice.TEXTURE_SAMPLES_8,
	16: RenderingDevice.TEXTURE_SAMPLES_16,
	32: RenderingDevice.TEXTURE_SAMPLES_32,
	64: RenderingDevice.TEXTURE_SAMPLES_64,
}

var rd: RenderingDevice


func _initialize():
	rd = RenderingServer.create_local_rendering_device()
	if rd == null:
		printerr("expected a local RenderingDevice, found none")
		quit(1)
		return
	print("DEVICE ", rd.get_device_name())
	var cases: Array = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	for spec in cases:
		print("CASE ", JSON.stringify(run_case(spec)))
	rd.free()
	quit()


func run_case(spec: Dictionary) -> Dictionary:
	var compiled := compile(spec)
	if compiled.has("verdict"):
		return {"name": spec.name, "verdict": compiled.verdict}
	var shader := rd.shader_create_from_spirv(compiled.spirv)
	if not shader.is_valid():
		return {"name": spec.name, "verdict": {"kind": "pipeline error", "message": "shader_create_from_spirv failed"}}
	var pipeline := rd.compute_pipeline_create(shader, specialization(spec.get("specialization", [])))
	if not pipeline.is_valid():
		rd.free_rid(shader)
		return {"name": spec.name, "verdict": {"kind": "pipeline error", "message": "compute_pipeline_create failed"}}
	if spec.get("compileOnly", false):
		rd.free_rid(shader)
		return {"name": spec.name, "verdict": {"kind": "accepted"}}
	var resources := create_resources(spec.resources)
	var sets := uniform_sets(spec.resources, resources, shader)
	for step in spec.dispatches:
		var list := rd.compute_list_begin()
		rd.compute_list_bind_compute_pipeline(list, pipeline)
		for index in sets:
			rd.compute_list_bind_uniform_set(list, sets[index], index)
		if step.has("pushConstant"):
			var bytes: PackedByteArray = step.pushConstant.hex_decode()
			rd.compute_list_set_push_constant(list, bytes, bytes.size())
		rd.compute_list_dispatch(list, int(step.groups[0]), int(step.groups[1]), int(step.groups[2]))
		rd.compute_list_end()
		rd.submit()
		rd.sync()
	var outputs := {}
	for index in spec.resources.size():
		var resource: Dictionary = spec.resources[index]
		# The first resource at a binding is the bound one (rendering_device.cpp:3723).
		if resource.type == SAMPLER or is_multisample(resource) or outputs.has(key_of(resource)):
			continue
		outputs[key_of(resource)] = read_back_elements(resource, resources[index]).hex_encode()
	for set_rid in sets.values():
		rd.free_rid(set_rid)
	for rids in resources:
		for rid in rids:
			rd.free_rid(rid)
	rd.free_rid(pipeline)
	rd.free_rid(shader)
	return {"name": spec.name, "verdict": {"kind": "accepted"}, "outputs": outputs}


# The SPIR-V of the case, or a verdict when Godot refuses its file or its stage.
func compile(spec: Dictionary) -> Dictionary:
	if spec.has("raw"):
		var source := RDShaderSource.new()
		source.source_compute = spec.raw
		var raw := rd.shader_compile_spirv_from_source(source)
		if raw.compile_error_compute != "":
			return {"verdict": {"kind": "compile error", "message": raw.compile_error_compute}}
		return {"spirv": raw}
	var file := load("res://" + spec.shader) as RDShaderFile
	if file == null:
		return {"verdict": {"kind": "load error", "message": "load() returned no RDShaderFile"}}
	if file.base_error != "":
		return {"verdict": {"kind": "file error", "message": file.base_error}}
	var version: String = spec.get("version", "")
	var spirv := file.get_spirv(version)
	if spirv == null:
		return {"verdict": {"kind": "file error", "message": "no version " + version}}
	if spirv.compile_error_compute != "":
		return {"verdict": {"kind": "compile error", "message": spirv.compile_error_compute}}
	return {"spirv": spirv}


func specialization(constants: Array) -> Array[RDPipelineSpecializationConstant]:
	var out: Array[RDPipelineSpecializationConstant] = []
	for constant in constants:
		var entry := RDPipelineSpecializationConstant.new()
		entry.constant_id = int(constant.id)
		# JSON reads every number as a float, and Godot takes the constant's type from the Variant's.
		entry.value = int(constant.value) if constant.type in ["int", "uint"] else constant.value
		out.append(entry)
	return out


# An array resource's elements, each with the resource's set, binding and type; else the resource alone.
func elements_of(resource: Dictionary) -> Array:
	if not resource.has("elements"):
		return [resource]
	var out := []
	for element in resource.elements:
		var merged: Dictionary = resource.duplicate()
		merged.merge(element, true)
		out.append(merged)
	return out


# One list of RIDs per resource: an array resource binds one per element.
func create_resources(specs: Array) -> Array:
	var out := []
	for resource in specs:
		var rids: Array[RID] = []
		for element in elements_of(resource):
			rids.append(create_resource(element))
		out.append(rids)
	return out


func create_resource(resource: Dictionary) -> RID:
	var bytes: PackedByteArray = resource.get("bytes", "").hex_decode()
	match resource.type:
		STORAGE_BUFFER:
			return rd.storage_buffer_create(bytes.size(), bytes)
		UNIFORM_BUFFER:
			return rd.uniform_buffer_create(bytes.size(), bytes)
		SAMPLER:
			return rd.sampler_create(sampler_state(resource.get("sampler", {})))
	if is_multisample(resource):
		return create_multisample_texture(resource, bytes)
	return rd.texture_create(texture_format(resource), RDTextureView.new(), layers_of(resource, bytes))


func texture_format(resource: Dictionary) -> RDTextureFormat:
	var format := RDTextureFormat.new()
	format.format = RenderingDevice[resource.format]
	format.width = int(resource.width)
	format.height = int(resource.height)
	var depth := int(resource.get("depth", 1))
	match resource.get("dimension", "2d"):
		"3d":
			format.texture_type = RenderingDevice.TEXTURE_TYPE_3D
			format.depth = depth
		"1d":
			format.texture_type = RenderingDevice.TEXTURE_TYPE_1D
		"1d array":
			format.texture_type = RenderingDevice.TEXTURE_TYPE_1D_ARRAY
			format.array_layers = depth
		"2d array":
			format.texture_type = RenderingDevice.TEXTURE_TYPE_2D_ARRAY
			format.array_layers = depth
		"cube":
			format.texture_type = RenderingDevice.TEXTURE_TYPE_CUBE
			format.array_layers = depth
		"cube array":
			format.texture_type = RenderingDevice.TEXTURE_TYPE_CUBE_ARRAY
			format.array_layers = depth
	if is_multisample(resource):
		format.samples = SAMPLE_COUNTS[int(resource.samples)]
		format.usage_bits = (
			RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT
			| (RenderingDevice.TEXTURE_USAGE_STORAGE_BIT if resource.type == IMAGE else 0)
			| (
				RenderingDevice.TEXTURE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT
				if is_depth(resource)
				else RenderingDevice.TEXTURE_USAGE_COLOR_ATTACHMENT_BIT
			)
		)
		return format
	format.usage_bits = (
		RenderingDevice.TEXTURE_USAGE_STORAGE_BIT
		| RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT
		| RenderingDevice.TEXTURE_USAGE_CAN_UPDATE_BIT
		| RenderingDevice.TEXTURE_USAGE_CAN_COPY_FROM_BIT
	)
	return format


func is_multisample(resource: Dictionary) -> bool:
	return int(resource.get("samples", 1)) > 1


func is_depth(resource: Dictionary) -> bool:
	return resource.format.begins_with("DATA_FORMAT_D")


func create_multisample_texture(resource: Dictionary, bytes: PackedByteArray) -> RID:
	var texture := rd.texture_create(texture_format(resource), RDTextureView.new())
	fill_by_draw(resource, texture, bytes)
	return texture


func layer_slice(texture: RID, layer: int) -> RID:
	return rd.texture_create_shared_from_slice(
		RDTextureView.new(), texture, layer, 0, 1, RenderingDevice.TEXTURE_SLICE_2D
	)


# Vulkan uploads into single-sample images only, so a draw writes each word of `bytes` into its sample.
func fill_by_draw(resource: Dictionary, texture: RID, bytes: PackedByteArray) -> void:
	var pattern := RegEx.create_from_string("^DATA_FORMAT_(?:D32|((?:[RGBA]32)+))_(SFLOAT|UINT|SINT)$")
	var matched := pattern.search(resource.format)
	if matched == null:
		printerr("expected a 32-bit float, unsigned, signed or depth multisample format, found ", resource.format)
		quit(1)
		return
	var channels := 1 if is_depth(resource) else matched.get_string(1).length() / 3
	var colours: Array = FILL_COLOURS[matched.get_string(2)]
	var defines := "#define CHANNELS %d\n#define COLOUR %s\n" % [channels, colours[0]]
	defines += "#define CONVERT(word) %s(word)\n" % colours[1]
	if is_depth(resource):
		defines += "#define DEPTH\n"
	var source := RDShaderSource.new()
	source.source_vertex = FILL_VERTEX
	source.source_fragment = FILL_FRAGMENT.replace("#version 450\n", "#version 450\n" + defines)
	var spirv := rd.shader_compile_spirv_from_source(source)
	if spirv.compile_error_vertex != "" or spirv.compile_error_fragment != "":
		printerr(spirv.compile_error_vertex, spirv.compile_error_fragment)
		quit(1)
		return
	var shader := rd.shader_create_from_spirv(spirv)
	var layers := int(resource.get("depth", 1)) if resource.get("dimension", "2d") == "2d array" else 1
	var slices: Array[RID] = []
	var framebuffers: Array[RID] = []
	for layer in layers:
		var slice := texture if layers == 1 else layer_slice(texture, layer)
		slices.append(slice)
		framebuffers.append(rd.framebuffer_create([slice]))
	var multisample := RDPipelineMultisampleState.new()
	multisample.sample_count = SAMPLE_COUNTS[int(resource.samples)]
	multisample.enable_sample_shading = true
	multisample.min_sample_shading = 1.0
	var depth_stencil := RDPipelineDepthStencilState.new()
	var blend := RDPipelineColorBlendState.new()
	if is_depth(resource):
		depth_stencil.enable_depth_test = true
		depth_stencil.enable_depth_write = true
		depth_stencil.depth_compare_operator = RenderingDevice.COMPARE_OP_ALWAYS
	else:
		blend.attachments = [RDPipelineColorBlendStateAttachment.new()]
	var pipeline := rd.render_pipeline_create(
		shader,
		rd.framebuffer_get_format(framebuffers[0]),
		RenderingDevice.INVALID_ID,
		RenderingDevice.RENDER_PRIMITIVE_TRIANGLES,
		RDPipelineRasterizationState.new(),
		multisample,
		depth_stencil,
		blend
	)
	var words := rd.storage_buffer_create(bytes.size(), bytes)
	var words_uniform := RDUniform.new()
	words_uniform.uniform_type = RenderingDevice.UNIFORM_TYPE_STORAGE_BUFFER
	words_uniform.binding = 0
	words_uniform.add_id(words)
	var words_set := rd.uniform_set_create([words_uniform], shader, 0)
	for layer in layers:
		var parameter_words := [int(resource.width), int(resource.samples), int(resource.height), layer]
		var parameters := PackedInt32Array(parameter_words).to_byte_array()
		var list := rd.draw_list_begin(framebuffers[layer], RenderingDevice.DRAW_CLEAR_ALL, [Color()])
		rd.draw_list_bind_render_pipeline(list, pipeline)
		rd.draw_list_bind_uniform_set(list, words_set, 0)
		rd.draw_list_set_push_constant(list, parameters, parameters.size())
		rd.draw_list_draw(list, false, 1, 3)
		rd.draw_list_end()
	rd.submit()
	rd.sync()
	for rid in [words_set, words, pipeline, shader] + framebuffers:
		rd.free_rid(rid)
	if layers > 1:
		for slice in slices:
			rd.free_rid(slice)


# One uniform set for each descriptor set the resources name, by its index.
func uniform_sets(specs: Array, resources: Array, shader: RID) -> Dictionary:
	var by_set := {}
	for index in specs.size():
		var resource: Dictionary = specs[index]
		var set_index := int(resource.set)
		if not by_set.has(set_index):
			by_set[set_index] = []
		by_set[set_index].append(uniform_of(resource, resources[index]))
	var sets := {}
	for set_index in by_set:
		sets[set_index] = rd.uniform_set_create(by_set[set_index], shader, set_index)
	return sets


func uniform_of(resource: Dictionary, rids: Array[RID]) -> RDUniform:
	var uniform := RDUniform.new()
	uniform.binding = int(resource.binding)
	match resource.type:
		STORAGE_BUFFER:
			uniform.uniform_type = RenderingDevice.UNIFORM_TYPE_STORAGE_BUFFER
		UNIFORM_BUFFER:
			uniform.uniform_type = RenderingDevice.UNIFORM_TYPE_UNIFORM_BUFFER
		IMAGE:
			uniform.uniform_type = RenderingDevice.UNIFORM_TYPE_IMAGE
		SAMPLED_TEXTURE:
			uniform.uniform_type = RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE
			# Each element takes a sampler and then its texture.
			for rid in rids:
				uniform.add_id(rd.sampler_create(sampler_state(resource.get("sampler", {}))))
				uniform.add_id(rid)
			return uniform
		TEXTURE:
			uniform.uniform_type = RenderingDevice.UNIFORM_TYPE_TEXTURE
		SAMPLER:
			uniform.uniform_type = RenderingDevice.UNIFORM_TYPE_SAMPLER
	for rid in rids:
		uniform.add_id(rid)
	return uniform


# A layered texture takes one byte array per layer; a 3D texture takes its slices in one.
func layers_of(resource: Dictionary, bytes: PackedByteArray) -> Array[PackedByteArray]:
	if not is_layered(resource):
		return [bytes]
	var layers := int(resource.depth)
	var layer_bytes := bytes.size() / layers
	var out: Array[PackedByteArray] = []
	for layer in layers:
		out.append(bytes.slice(layer * layer_bytes, (layer + 1) * layer_bytes))
	return out


# The case's sampler settings, as the port's SamplerSettings name them; Godot's defaults where none.
func sampler_state(settings: Dictionary) -> RDSamplerState:
	var state := RDSamplerState.new()
	if settings.get("filter", "nearest") == "linear":
		state.mag_filter = RenderingDevice.SAMPLER_FILTER_LINEAR
		state.min_filter = RenderingDevice.SAMPLER_FILTER_LINEAR
	var repeat: int = {
		"clamp": RenderingDevice.SAMPLER_REPEAT_MODE_CLAMP_TO_EDGE,
		"repeat": RenderingDevice.SAMPLER_REPEAT_MODE_REPEAT,
		"mirror": RenderingDevice.SAMPLER_REPEAT_MODE_MIRRORED_REPEAT,
	}[settings.get("repeat", "clamp")]
	state.repeat_u = repeat
	state.repeat_v = repeat
	state.repeat_w = repeat
	return state


# Every element's bytes, one after another.
func read_back_elements(resource: Dictionary, rids: Array) -> PackedByteArray:
	var elements := elements_of(resource)
	var out := PackedByteArray()
	for element in elements.size():
		out.append_array(read_back(elements[element], rids[element]))
	return out


func read_back(resource: Dictionary, rid: RID) -> PackedByteArray:
	if resource.type != IMAGE and resource.type != SAMPLED_TEXTURE and resource.type != TEXTURE:
		return rd.buffer_get_data(rid)
	if not is_layered(resource):
		return rd.texture_get_data(rid, 0)
	var out := PackedByteArray()
	for layer in int(resource.depth):
		out.append_array(rd.texture_get_data(rid, layer))
	return out


func is_layered(resource: Dictionary) -> bool:
	return resource.get("dimension", "2d") in ["1d array", "2d array", "cube", "cube array"]


func key_of(resource: Dictionary) -> String:
	return "%d:%d" % [int(resource.set), int(resource.binding)]
