/** One template uniform and how a frame gives its value. */
export interface Binding<Scene> {
  readonly uniform: string;
  /** Where Godot's C++ writes the value. */
  readonly godot: string;
  readonly value: (scene: Scene) => unknown;
}

/**
 * Writes each value of `uniforms` that `table` names, from `scene`. A template stage may read none.
 * @canonical write a template's uniforms from a binding table
 * @perFrame
 */
export function writeBindings<Scene>(
  table: readonly Binding<Scene>[],
  uniforms: ReadonlyMap<string, { value: unknown } | { readonly array: unknown[] }>,
  scene: Scene
): void {
  for (let index = 0; index < table.length; index++) {
    const binding = table[index]!;
    const node = uniforms.get(binding.uniform);
    if (!node) continue;
    const value = binding.value(scene);
    if ('array' in node && Array.isArray(value)) copyInto(node.array, value);
    // A number compared first, -0 written: storing a fraction boxes it. Other getters may build values.
    else if ('value' in node) {
      if (typeof value !== 'number' || node.value !== value || value === 0) node.value = value;
    } else
      throw new Error(`expected an array value for the block array ${binding.uniform}, got ${typeof value}`);
  }
}

/** `values` over the start of `array`. Indexed, not a spread `splice`: that builds two arrays a call. */
function copyInto(array: unknown[], values: readonly unknown[]): void {
  for (let index = 0; index < values.length; index++) array[index] = values[index];
}
