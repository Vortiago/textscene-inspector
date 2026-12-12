/** `T` with its `readonly` modifiers removed, for a value built field by field before it is shared. */
export type Writable<T> = { -readonly [K in keyof T]: T[K] };
