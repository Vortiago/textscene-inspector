/** Varying slots on desktop GPUs and lavapipe: 128 lanes / 4 (`rendering_device_driver_vulkan.cpp:6476`). */
export const VULKAN_VARYINGS = 32;

/** A buffer's size rounds up to this or more (rendering_device_driver_vulkan.cpp:1726). */
export const VULKAN_BUFFER_ALIGNMENT = 16;

/** Reflection pads a push constant block's std430 size to this (rendering_shader_container.cpp:587). */
export const PUSH_CONSTANT_ALIGNMENT = 16;

/** The most push constant bytes a list takes (rendering_device.h:1115). */
export const PUSH_CONSTANT_BYTES_AT_MOST = 128;

/** The most a `local_size` axis takes under glslang's default resources (register_types.cpp:90). */
export const GLSLANG_WORKGROUP_SIZE_AT_MOST = [1024, 1024, 64] as const;

/** The most invocations a workgroup runs on lavapipe (rendering_device_driver_vulkan.cpp:6449). */
export const VULKAN_WORKGROUP_INVOCATIONS_AT_MOST = 1024;

/** The most an axis of a workgroup reaches on lavapipe (rendering_device_driver_vulkan.cpp:6452). */
export const VULKAN_WORKGROUP_SIZE_AT_MOST = 1024;
