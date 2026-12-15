import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

const inMain = (body: string, before = '') => floatResultsOf(`${before}\nvoid main() {\n${body}\n}`);

describe('a value a store keeps', () => {
  it('copies a variable another variable is declared from', () => {
    const values = inMain(`
  vec3 a = vec3(1.0, 2.0, 3.0);
  vec3 b = a;
  b.x = 9.0;
  result.values[0] = a.x;
  result.values[1] = b.x;`);
    expect(values.slice(0, 2)).toEqual([1, 9]);
  });

  it('copies a variable an array is built from', () => {
    const values = inMain(`
  vec2 a = vec2(1.0, 2.0);
  vec2 items[2] = vec2[2](a, a);
  items[0].x = 7.0;
  result.values[0] = a.x;
  result.values[1] = items[0].x;
  result.values[2] = items[1].x;`);
    expect(values.slice(0, 3)).toEqual([1, 7, 1]);
  });

  it('copies a variable a struct is built from', () => {
    const values = inMain(
      `
  vec2 a = vec2(1.0, 2.0);
  Pair pair = Pair(a, 3.0);
  pair.first.x = 8.0;
  result.values[0] = a.x;
  result.values[1] = pair.first.x;`,
      'struct Pair { vec2 first; float second; };'
    );
    expect(values.slice(0, 2)).toEqual([1, 8]);
  });

  it('copies a variable passed to a function that writes its parameter', () => {
    const values = inMain(
      `
  vec2 a = vec2(1.0, 2.0);
  float seen = shifted(a);
  result.values[0] = a.x;
  result.values[1] = seen;`,
      'float shifted(vec2 v) { v.x += 10.0; return v.x; }'
    );
    expect(values.slice(0, 2)).toEqual([1, 11]);
  });

  it('copies a returned variable, so the caller holds its own', () => {
    const values = inMain(
      `
  vec2 a = pick();
  vec2 b = pick();
  a.x = 5.0;
  result.values[0] = b.x;`,
      'vec2 kept = vec2(1.0, 2.0);\nvec2 pick() { return kept; }'
    );
    expect(values[0]).toBe(1);
  });

  it('keeps a built value apart from the operands it came from', () => {
    const values = inMain(`
  vec2 a = vec2(1.0, 2.0);
  vec2 b = vec2(a.x, a.y);
  vec2 c = a + a;
  b.x = 4.0;
  c.y = 6.0;
  result.values[0] = a.x;
  result.values[1] = a.y;
  result.values[2] = b.x;
  result.values[3] = c.y;`);
    expect(values.slice(0, 4)).toEqual([1, 2, 4, 6]);
  });
});

describe('a constructor of scalars of its own kind', () => {
  it('builds vectors and matrices lane by lane', () => {
    const values = inMain(`
  float x = 3.0;
  vec3 v = vec3(x, x + 1.0, x + 2.0);
  mat2 m = mat2(x, 1.0, 2.0, x);
  result.values[0] = v.z;
  result.values[1] = m[1][1];
  result.values[2] = float(x);`);
    expect(values.slice(0, 3)).toEqual([5, 3, 3]);
  });
});
