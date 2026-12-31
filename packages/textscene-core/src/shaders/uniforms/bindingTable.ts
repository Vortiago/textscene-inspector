import { perObject } from '@textscene/utils/perObject';

/** One template uniform and how a frame gives its value. */
export interface WriterBinding<Scene> {
  readonly uniform: string;
  /** Where Godot's C++ writes the value. */
  readonly godot: string;
  /** A table that returns a scratch value keeps it with the writer until that member changes again. */
  readonly value: (scene: Scene, writer: Target) => unknown;
}

/** Public tables let a host read each member directly from the scene. */
export interface Binding<Scene> extends WriterBinding<Scene> {
  readonly value: (scene: Scene) => unknown;
}

type Target = { value: unknown } | { readonly array: unknown[] };
type UniformNames = readonly Pick<Binding<unknown>, 'uniform'>[];

/** Each layout resolves the names once. The next stage can add or replace uniforms. */
export class BindingTargets<T extends Target> extends Map<string, T> {
  private rows?: (table: UniformNames) => readonly (T | undefined)[];

  /** @perFrame */
  forTable(table: UniformNames): readonly (T | undefined)[] {
    return (this.rows ??= perObject(this.match))(table);
  }

  /** @notPerFrame once per table after a change to the declarations */
  private readonly match = (table: UniformNames) => table.map(({ uniform }) => this.get(uniform));

  override set(name: string, target: T): this {
    this.rows = undefined;
    return super.set(name, target);
  }

  override delete(name: string): boolean {
    this.rows = undefined;
    return super.delete(name);
  }

  override clear(): void {
    this.rows = undefined;
    super.clear();
  }
}

/**
 * Writes each value of `uniforms` that `table` names, from `scene`. A template stage may read none.
 * @canonical write a template's uniforms from a binding table
 * @perFrame
 */
export function writeBindings<Scene>(
  table: readonly WriterBinding<Scene>[],
  uniforms: ReadonlyMap<string, Target>,
  scene: Scene
): void {
  const targets: readonly (Target | undefined)[] | undefined =
    uniforms instanceof BindingTargets ? uniforms.forTable(table) : undefined;
  for (let index = 0; index < table.length; index++) {
    const binding = table[index]!;
    const node = targets ? targets[index] : uniforms.get(binding.uniform);
    if (!node) continue;
    const value = binding.value(scene, node);
    if (Array.isArray(value) && 'array' in node) copyInto(node.array, value);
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
