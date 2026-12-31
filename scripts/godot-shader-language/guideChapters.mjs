import { isFunctionRow } from '../../packages/textscene-core/src/shaders/language/instructionFamily.ts';
import { LIT_OUTPUT_BUILT_INS } from '../../apps/textscene-three-godot-shaders/tests/e2e/meshScenes.mjs';

/** The rows whose ids `ids` lists. */
const rowsWithIds = (ids) => (row) => ids.includes(row.id);

/** The rows of the operator `op`, `OP_ADD(int,int)` and the rest. */
const operatorRows = (op) => (row) => row.id.startsWith(`${op}(`);

/** The rows of any of the operators `ops`. */
const anyOperatorRows = (ops) => (row) => ops.some((op) => row.id.startsWith(`${op}(`));

/** The rows of the built-in functions `names`, `sin(vec2)` and the rest. */
const functionRows = (names) => (row) =>
  isFunctionRow(row) && names.some((name) => row.id.startsWith(`${name}(`));

const VALUE_TYPES = new Set([
  'bool',
  'bvec2',
  'bvec3',
  'bvec4',
  'int',
  'ivec2',
  'ivec3',
  'ivec4',
  'uint',
  'uvec2',
  'uvec3',
  'uvec4',
  'float',
  'vec2',
  'vec3',
  'vec4',
  'mat2',
  'mat3',
  'mat4',
]);

const TYPES_AND_LITERALS = {
  file: 'types-and-literals.md',
  title: 'Types and literals',
  intro: `The value types of the shading language, the precision words, and the literals of each scalar type. A value of each type passes through a function and back, bit for bit.`,
  sections: [
    {
      heading: 'Value types',
      rows: (row) => row.family === 'data type' && VALUE_TYPES.has(row.id),
      what: "The scalars `bool`, `int`, `uint` and `float`, their vectors of 2 to 4 lanes (`bvec3`, `ivec2`, `uvec4`, `vec3`), and the float matrices `mat2` to `mat4`, stored column by column. An `int` holds 32 bits in two's complement, a `uint` 32 bits without a sign, and a `float` a 32-bit float.",
      tsl: 'int(a), ivec3(a), mat3(a)',
    },
    {
      heading: 'Precision words',
      rows: (row) => /^(lowp|mediump|highp)$/.test(row.id),
      what: '`lowp`, `mediump` and `highp` stand before a type. Godot refuses one on a `bool` type. Godot writes the word into its GLSL, and the probe GPU computes every precision in 32 bits, so the result equals `highp`. The transpiler keeps every value in 32 bits.',
      tsl: 'the value with no precision',
    },
    {
      heading: 'Float literals',
      rows: (row) => row.id === 'float literal',
      what: `A literal such as \`2.5\`, \`.5\`, \`1e-3\` or \`2.5f\`. Godot reads the text with its own decimal reader, keeps a 32-bit float, and writes the float back into the GLSL it compiles with 14 decimals (\`shader_compiler.cpp:180\`). So a value under \`1e-14\` draws as \`0.0\`, a value with more digits draws with fewer, and a literal past the float range, such as \`1e39\`, fails to compile. The transpiler gives each literal the float that this chain gives.

Arithmetic of literals alone, such as \`58.656 + 74.377\`, never reaches the GPU as arithmetic. Godot's GLSL compiler, glslang, folds every operator of constants on the CPU (\`Constant.cpp\`): it reads each number of Godot's text as a double, folds float arithmetic in double precision and rounds the result once. It folds integers, conversions, comparisons, swizzles, elements, matrix products, a matrix of another matrix, \`?:\` and most built-in calls too, as the x86-64 build of Godot computes them. The transpiler folds the same subtrees the same way and writes the constant. So a float result can differ by one unit from the same sum in 32-bit floats, and \`9u << 85u\` is \`9u << 21u\`, where the GPU gives 0. Godot also folds a constructor of literals, and a negated literal at the top of an expression, into one constant (\`shader_language.cpp:7840\`).`,
      tsl: 'float(value)',
    },
    {
      heading: 'Integer literals',
      rows: (row) => /^(int|uint) literal$/.test(row.id),
      what: 'A decimal or `0x` literal is an `int`, and with a `u` after it a `uint`. An `int` literal past 2147483647, such as `2147483648`, `99999999999` or `0xffffffff`, is -2147483648 in Godot 4.6.3. A `uint` literal wraps past 4294967295: `4294967296u` is `0u`. A negated literal folds into one constant: `-1u` is 4294967295.',
      tsl: 'int(value), uint(value)',
    },
    {
      heading: 'Boolean literals',
      rows: (row) => /^(true|false)$/.test(row.id),
      what: '`true` and `false`, the two values of a `bool`.',
      tsl: 'bool(value)',
    },
  ],
};

const ARITHMETIC = [
  ['OP_ADD', '+', 'add', 'adds'],
  ['OP_SUB', '-', 'sub', 'subtracts'],
  ['OP_MUL', '*', 'mul', 'multiplies'],
  ['OP_DIV', '/', 'div', 'divides'],
];

const MATRIX_NOTES = {
  OP_ADD: 'A matrix and a float add lane by lane.',
  OP_SUB:
    'A matrix less a float subtracts lane by lane. three 0.187 writes `matrix - float` as `float - matrix`, so the transpiler subtracts column by column.',
  OP_MUL:
    'A matrix times a matrix or a vector is the linear algebra product: `m * v` treats `v` as a column, `v * m` as a row. A matrix times a float scales each lane. Godot 4.6.3 ends its process on `mat4 * vec4` where it knows both values, `mat4(2.0) * vec4(1.0)`: its fold reads past the vector (`shader_language.cpp:2401`). The transpiler refuses that expression with a message of its own.',
  OP_DIV:
    'A matrix divides by a matrix lane by lane. glslang writes `matrix / float` as the matrix times the reciprocal of the float, so a lane can land one unit off a true division. The transpiler does the same. Godot computes an operator of constants as it reads it (`shader_language.cpp:2065`), and refuses an `int` or `ivec` division by a zero it knows, `5 / (1 - 1)`, with "Division by zero error.". It does not check a `uvec` divisor: glslang folds a `uvec` division by a zero constant to the largest `uint`. A divisor in brackets folds, so `5 / (-0)` is refused and `5 / -0` is not. The least `int` divided by -1, both known, ends the Godot process: the transpiler refuses that expression with a message of its own.',
};

function arithmeticSection([op, token, method, verb]) {
  return {
    heading: `\`${token}\` (${op})`,
    rows: operatorRows(op),
    what: `\`a ${token} b\` ${verb} lane by lane, on \`int\`, \`uint\` and \`float\` scalars and vectors. Two vectors must have the same size and scalar type. A scalar on either side applies to every lane of the vector on the other side. An \`int\` or a \`uint\` wraps at 32 bits. ${MATRIX_NOTES[op]}`,
    tsl: `a.${method}(b)`,
  };
}

const ARITHMETIC_CHAPTER = {
  file: 'arithmetic.md',
  title: 'Arithmetic',
  intro: `The arithmetic operators on every numeric type, negation, and the steps \`++\` and \`--\`. A function of this chapter's instructions transpiles to TSL nodes that compute what Godot computes, bit for bit, on the GPU that ran the probes.

The GPU sets the edge cases, not the transpiler. On the probe GPU, a float operator reads a subnormal input as zero, negation keeps it, and \`0.0 / 0.0\` is NaN. An integer division by zero, an \`int\` \`%\` with a negative operand and a shift by a count past 31 or under 0 have no result GLSL defines. The probes show what the probe GPU gives, the same in Godot and in the transpilation. A shift of a variable by a negative count can still differ, because no fold sets its result: the two sides reach the driver through different compilers, and each gives its own answer. On the probe GPU and one input, \`a0 << ~18\` gives 0 in Godot and \`0xffffffac\` in the browser.

What to expect: a transpiled function gives Godot's result, bit for bit, except where a GPU driver rewrites inexact float arithmetic. A driver may regroup operations or replace \`x + -x\` with \`0.0\`. Godot and the browser hand the driver different code for the same function, so a rewrite can happen on one side only. On the probe GPU, \`vec2(a0 - a2) - vec2(0.875, a2)\` at \`a0 = 16777216.0\`, \`a2 = 0.5\` gives 16777215.0 in Godot. In the browser the driver computes \`(a0 - 0.875) - a2\`, and the first lane is 16777214.0. The same function on scalars gives the same result on both sides. Most such differences are one unit in the last place. Near infinity, zero and NaN, one side can give NaN where the other gives \`-0.0\`.

Godot 4.6.3 ends, and runs no shader, on two expressions of constants: \`mat4 * vec4\`, which its evaluation reads past the vector's last lane (\`shader_language.cpp:2406\`), and the least \`int\` divided by -1, which traps the CPU (\`shader_language.cpp:2245\`). The transpiler refuses each with \`Godot 4.6.3 aborts on this expression\` and the cause. The same operators on a variable, or \`mat3 * vec3\` of constants, transpile.`,
  sections: [
    ...ARITHMETIC.map(arithmeticSection),
    {
      heading: '`%` (OP_MOD)',
      rows: operatorRows('OP_MOD'),
      what: '`a % b` is the remainder of an `int` or `uint` division, lane by lane. A float has no `%` in the shading language: `mod()` is a function. Godot refuses a remainder by a zero it knows, of every integer type, with "Modulo by zero error.".',
      tsl: 'a.mod(b)',
    },
    {
      heading: 'Negation `-a` (OP_NEGATE)',
      rows: operatorRows('OP_NEGATE'),
      what: '`-a` flips the sign of each lane, `0.0` and NaN included. An `int` wraps, so `-(-2147483648)` is -2147483648, and a `uint` negates modulo 2^32. When the text Godot writes for `a` already starts with a minus, Godot writes `a` alone (`shader_compiler.cpp:1141`). So `-(-a)` draws as `-a`, `-((-a).y)` as `-a.y`, `-(--a)` as `--a` and `-(-1.5) + b` as `-1.5 + b`. The transpiler draws them as Godot does.',
      tsl: 'a.negate()',
    },
    {
      heading: 'Steps `++a`, `--a`, `a++`, `a--`',
      rows: anyOperatorRows(['OP_INCREMENT', 'OP_DECREMENT', 'OP_POST_INCREMENT', 'OP_POST_DECREMENT']),
      what: "A step adds or takes one from every lane of an argument, a swizzle of one or an element of one. `++a` gives the new value and `a++` the old one. TSL nodes hold no state, so the transpiler keeps each argument's current value and writes the step there.",
      tsl: 'a.add(1), with the argument value replaced',
    },
  ],
};

const BITS_CHAPTER = {
  file: 'bits.md',
  title: 'Bit operators',
  intro: 'The bit operators on `int` and `uint` scalars and vectors. Each works on the 32 bits of a lane.',
  sections: [
    {
      heading: '`&`, `|` and `^` (OP_BIT_AND, OP_BIT_OR, OP_BIT_XOR)',
      rows: anyOperatorRows(['OP_BIT_AND', 'OP_BIT_OR', 'OP_BIT_XOR']),
      what: '`a & b`, `a | b` and `a ^ b` combine the bits of each lane. A scalar on either side applies to every lane of the vector on the other side.',
      tsl: 'a.bitAnd(b), a.bitOr(b), a.bitXor(b)',
    },
    {
      heading: '`~a` (OP_BIT_INVERT)',
      rows: operatorRows('OP_BIT_INVERT'),
      what: '`~a` flips every bit of each lane.',
      tsl: 'a.bitNot()',
    },
    {
      heading: '`<<` and `>>` (OP_SHIFT_LEFT, OP_SHIFT_RIGHT)',
      rows: anyOperatorRows(['OP_SHIFT_LEFT', 'OP_SHIFT_RIGHT']),
      what: '`a << b` moves the bits of each lane left by `b`, and `a >> b` right. `>>` keeps the sign of an `int` and fills a `uint` with zeros. A shift by 32 or more, or by a negative amount, has no result GLSL defines. A shift of constants folds in glslang with the count taken modulo 32, and the transpiler writes that constant.',
      tsl: 'a.shiftLeft(b), a.shiftRight(b)',
    },
  ],
};

const LOGIC_CHAPTER = {
  file: 'comparison-and-logic.md',
  title: 'Comparison and logic',
  intro: 'The comparisons, the logical operators and the conditional operator. Each gives one `bool`.',
  sections: [
    {
      heading: '`<`, `<=`, `>` and `>=`',
      rows: anyOperatorRows(['OP_LESS', 'OP_LESS_EQUAL', 'OP_GREATER', 'OP_GREATER_EQUAL']),
      what: 'Each compares two scalars of one type, `int`, `uint` or `float`. A comparison with NaN is false. Vectors compare with the functions `lessThan()` and the rest, not with these operators.',
      tsl: 'a.lessThan(b)',
    },
    {
      heading: '`==` and `!=`',
      rows: anyOperatorRows(['OP_EQUAL', 'OP_NOT_EQUAL']),
      what: '`a == b` is true when every lane is equal, and `a != b` when any lane differs, for two values of one type, matrices included. NaN equals nothing.',
      tsl: 'a.equal(b), all(equal(a, b)) for a vector',
    },
    {
      heading: '`&&`, `||` and `!`',
      rows: anyOperatorRows(['OP_AND', 'OP_OR', 'OP_NOT']),
      what: "`a && b`, `a || b` and `!a` on `bool` scalars. GLSL reads `b` only when `a` does not decide the result, so a step or an assignment inside `b` happens only then. The transpiler picks each argument's value after `b` with a select.",
      tsl: 'select(a, b, false)',
    },
    {
      heading: 'The conditional operator `c ? a : b`',
      rows: (row) => row.id.startsWith('OP_SELECT_IF(') || row.id === 'OP_SELECT_ELSE',
      what: '`c ? a : b` gives `a` when the `bool` `c` holds, and `b` otherwise. `a` and `b` have one type, any value type. GLSL runs one side, so a step or an assignment on the other side does not happen. Godot keeps a negated constant in a part as it reads it and negates the constant in place (`shader_language.cpp:7832`), so `c ? -vec2(1.0) : x` draws `vec2(1.0)` when `c` holds. The transpiler draws it as Godot does.',
      tsl: 'select(c, a, b)',
    },
  ],
};

const CONSTRUCTORS_CHAPTER = {
  file: 'constructors.md',
  title: 'Constructors and conversions',
  intro: 'The constructors of vectors and matrices, and the conversions between the scalar types.',
  sections: [
    {
      heading: 'Vector constructors',
      rows: (row) => row.family === 'constructor' && !row.returns.startsWith('mat'),
      what: "`vec3(a, b)` fills the lanes of the new vector with the lanes of its arguments, in order. One scalar argument fills every lane. The argument lanes must add up to the vector size, and have the vector's scalar type. A literal of another scalar type converts where Godot converts it: `vec2(1, 2)` is `vec2(1.0, 2.0)`.",
      tsl: 'vec3(a, b)',
    },
    {
      heading: 'Matrix constructors',
      rows: (row) => row.family === 'constructor' && row.returns.startsWith('mat'),
      what: '`mat3(a, b, c)` takes one vector per column. `mat3(f)` puts the float `f` on the diagonal and zero elsewhere. three 0.187 converts one float to a matrix as an assignment GLSL refuses, so the transpiler writes the diagonal column by column.',
      tsl: 'mat3(a, b, c)',
    },
    {
      heading: 'Scalar conversions',
      rows: (row) => isFunctionRow(row) && /^(int|uint|float|bool)\(/.test(row.id),
      what: '`int(a)`, `uint(a)`, `float(a)` and `bool(a)` convert one scalar. A float converts to an integer toward zero. A `bool` is 1 or 0 as a number, and a number is `true` when it is not zero.',
      tsl: 'int(a)',
    },
    {
      heading: 'Vector and matrix conversions',
      rows: (row) => isFunctionRow(row) && /^(?:[biu]?vec\d|mat\d)\(/.test(row.id),
      what: '`ivec3(a)` converts each lane of a vector of the same size, as the scalar conversions do. `mat3(m)` takes the upper left of a larger matrix, or puts a smaller one in the upper left of the identity matrix.',
      tsl: 'ivec3(a), mat3(m)',
    },
    {
      heading: 'The constructor operator',
      rows: (row) => row.id === 'OP_CONSTRUCT',
      what: 'Godot holds every constructor and conversion as one operator node, `OP_CONSTRUCT`, with the overload row that matched.',
      tsl: 'the constructor of the row',
    },
  ],
};

const ACCESS_CHAPTER = {
  file: 'swizzles-and-indexes.md',
  title: 'Swizzles and indexes',
  intro: 'Reading and writing lanes of vectors and columns of matrices.',
  sections: [
    {
      heading: 'Swizzles',
      rows: (row) => row.family === 'swizzle',
      what: '`a.zyx` reads the named lanes of a vector of any scalar type, in any order, repeated or not, up to four. The letters come from one set: `xyzw`, `rgba` or `stpq`. Godot refuses a mix such as `a.xg`, and a letter past the vector, such as `.z` on a `vec2`. A swizzle with no letter twice can be assigned to: `a.zx = b` writes two lanes.',
      tsl: 'a.zyx',
    },
    {
      heading: 'Indexes `a[i]`',
      rows: (row) => row.id === 'OP_INDEX',
      what: '`a[i]` reads lane `i` of a vector or column `i` of a matrix, where `i` is an `int` or a `uint`. Godot refuses a constant index past the end. An index the shader computes past the end has no result GLSL defines. `a[i] = b` writes the lane or column.',
      tsl: 'a.element(i)',
    },
  ],
};

const ASSIGNMENT_CHAPTER = {
  file: 'assignments.md',
  title: 'Assignments',
  intro: `Assignments to a function's arguments, their swizzles and their elements. Godot lets a function assign its arguments. Local variables come with the statements slice (#1824).

TSL nodes hold no state, so the transpiler keeps each argument's current value and writes each assignment there. Godot writes an assignment without brackets into its GLSL (\`shader_compiler.cpp:1132\`), so GLSL binds the operator beside an assignment to the assignment's value: Godot draws \`(a = b) * a\` as \`a = (b * a)\`, and fails to compile \`b * (a = b)\`. The transpiler reads the text as GLSL does and refuses what GLSL refuses.`,
  sections: [
    {
      heading: '`=` (OP_ASSIGN)',
      rows: operatorRows('OP_ASSIGN'),
      what: '`a = b` writes `b` to `a` and gives the new value. A chain `a = b = c` writes `c` to both.',
      tsl: 'the argument value replaced by b',
    },
    {
      heading: 'Compound assignments',
      rows: (row) => /^OP_ASSIGN_\w+\(/.test(row.id),
      what: '`a += b`, `a -= b`, `a *= b`, `a /= b`, `a %= b`, `a <<= b`, `a >>= b`, `a &= b`, `a |= b` and `a ^= b` apply the operator to `a` and `b` and write the result to `a`. `v *= m` multiplies a vector by a matrix on the right.',
      tsl: 'the argument value replaced by a.add(b)',
    },
  ],
};

const STATEMENTS_CHAPTER = {
  file: 'statements.md',
  title: 'Functions and statements',
  intro:
    "The statements of a function body: local variables, blocks, `if`, the three loops, `switch`, `discard` and `return`, with arrays and structs, and the nodes of Godot's tree that hold them. Before the emitter, tree-to-tree lowerings rewrite each loop as `while (true)`, a `switch` as an `if` chain, and a `return` inside flow as a write of the result. Godot runs the printed text of each lowered tree, so each lowering is checked by Godot itself.",
  sections: [
    {
      heading: '`return`',
      rows: (row) => row.id === 'return' || row.id === 'FLOW_OP_RETURN',
      what: "`return a;` ends the function with the value `a`, of the function's return type. Godot refuses a non-void function with no `return`. A `return` inside a branch or a loop is lowered to a write of the result, a flag and a `break` from each loop around it.",
      tsl: "the `Fn`'s value: the lowered function's one `return`, the last statement",
    },
    {
      heading: 'Expression statements and `;`',
      rows: (row) => row.id === 'OP_EMPTY',
      what: 'An expression and a `;` before the `return` runs for its assignments and steps. A `;` alone is an empty statement.',
      tsl: 'nothing for `;`',
    },
    {
      heading: 'Local variables and `const`',
      rows: (row) => row.id === 'NODE_TYPE_VARIABLE_DECLARATION',
      what: "`float b = a;` declares a local variable, and `int b = a, c = 2;` declares several. A variable without a value holds what GLSL leaves undefined until a write. `const float k = 2.5;` declares a constant, which Godot refuses to write. Godot refuses a name declared twice in one function, an argument's name included, and a variable read in its own initialiser.",
      tsl: 'a TSL `Var` that starts at its value',
    },
    {
      heading: 'Blocks',
      rows: (row) => row.id === 'NODE_TYPE_BLOCK',
      what: '`{ ... }` runs its statements in order and opens a scope: a variable declared in it is gone after it. A block may declare a name of the block around it.',
      tsl: 'its statements, in order',
    },
    {
      heading: '`if` and `else`',
      rows: (row) => /^(if|else|FLOW_OP_IF|NODE_TYPE_CONTROL_FLOW)$/.test(row.id),
      what: '`if (c) s1 else s2` runs `s1` when `c` holds and `s2` when it does not. The condition must be a `bool`. An `else` belongs to the nearest `if` without one.',
      tsl: '`If(c, ...).Else(...)`',
    },
    {
      heading: 'Loops',
      rows: (row) => /^(for|while|do|FLOW_OP_(FOR|WHILE|DO))$/.test(row.id),
      what: '`for (init; c; step) s`, `while (c) s` and `do s while (c);` run `s` while `c` holds: `do` runs it once before the first test. A variable declared in `init` is gone after the loop. Each part of `for` may be empty, and an empty condition holds.',
      tsl: '`Loop(...)` over the lowered `while (true)`, with `if (!c) break;` inside',
    },
    {
      heading: '`break` and `continue`',
      rows: (row) => /^(break|continue|FLOW_OP_(BREAK|CONTINUE))$/.test(row.id),
      what: '`break` leaves the innermost loop or `switch`. `continue` goes to the next test of the innermost loop, and in a `for` it runs the step first. Godot refuses `continue` inside a `switch` and either word outside a loop.',
      tsl: '`Break()` and `Continue()`',
    },
    {
      heading: '`switch`',
      rows: (row) => /^(switch|case|default|FLOW_OP_(SWITCH|CASE|DEFAULT))$/.test(row.id),
      what: '`switch (a)` runs from the `case` whose integer constant equals `a`, or from `default`, until a `break`: a case without one falls through to the next. In Godot 4.6.3 a case without `break` that ends the `switch` takes the statements after the `switch` too, so Godot refuses such a function for its missing `return`.',
      tsl: '`If` chain in a `Loop` that runs once, over the lowered `switch`',
    },
    {
      heading: '`discard`',
      rows: (row) => /^(discard|FLOW_OP_DISCARD)$/.test(row.id),
      what: '`discard` drops the fragment: its pixel keeps what it held. It is allowed in a function the fragment function calls.',
      tsl: '`Discard()`',
    },
    {
      heading: 'Arrays',
      rows: (row) => /^(NODE_TYPE_ARRAY|NODE_TYPE_ARRAY_CONSTRUCT|length\[array\]\(\))$/.test(row.id),
      what: '`float v[3]` and `float[3] v` declare an array, `float[3](a, b, c)` and `float[](a, b, c)` construct one, and `{a, b, c}` initialises one. `v.length()` is the size. An index Godot folds out of range is refused.',
      tsl: '`array(...)` in a `Var`, its elements by `element(i)`',
    },
    {
      heading: 'Structs',
      rows: (row) => /^(struct|struct type|OP_STRUCT|NODE_TYPE_STRUCT)$/.test(row.id),
      what: '`struct Pair { float x; vec2 y; };` declares a struct before the functions. `Pair(a, b)` constructs one from a value of each member, in order, and `p.x` reads or writes a member.',
      tsl: 'one `Var` per member, and one array per member for an array of structs',
    },
    {
      heading: 'Tree nodes',
      rows: (row) => /^NODE_TYPE_(VARIABLE|CONSTANT|OPERATOR|MEMBER)$/.test(row.id),
      what: "Godot's tree holds an argument read as a variable node, a literal or a folded constant as a constant node, an operator as an operator node and a swizzle as a member node (`shader_language.h:372`). The transpiler's tree has the same nodes, each with its file, line and column.",
      tsl: 'one TSL node per tree node',
    },
  ],
};

const FUNCTIONS_CHAPTER = {
  file: 'functions.md',
  title: 'Functions and calls',
  intro:
    "The functions a shader declares and the calls between them: parameters with `in`, `out`, `inout` and `const`, overloads, struct and array arguments and return values, and `void` functions. Each function of the shader becomes one GLSL function, as in the GLSL Godot writes, through a TSL `Fn` with a layout. TSL's functions take values only, so an `out` or `inout` value goes back to the caller in a struct the function returns. A function called from 64 places is 10,430 characters of GLSL in this form, against 270,552 when each call site holds its own copy of the body.",
  sections: [
    {
      heading: 'Calls and overloads',
      rows: (row) => row.id === 'OP_CALL',
      what: '`f(a, b)` calls a function declared before the call. Godot picks the function of the argument types and sizes, and converts a scalar constant to the parameter type only when the function has no overload. A second function of one name must differ in its argument types: Godot names it `f@2` in its tree. Godot refuses recursion, a call of a function declared later, and arguments of no overload, with the message that names each candidate.',
      tsl: 'a call of the TSL `Fn` of the function, one GLSL function for each overload',
    },
    {
      heading: '`in`, `out` and `inout`',
      rows: (row) => /^(in|out|inout)$/.test(row.id),
      what: "An `in` parameter, the default, is a copy of the caller's value, which the function may change. An `out` parameter starts undefined, and the caller's variable takes its last value when the function returns. An `inout` parameter does both. An `out` or `inout` argument must be a variable, an array element or a member that is not of a constant, and Godot refuses a constant or an expression there. A `const` parameter takes any value and refuses a write.",
      tsl: "the `out` and `inout` values in a struct the GLSL function returns, written back to the caller's places in order",
    },
    {
      heading: '`void`',
      rows: (row) => row.id === 'void',
      what: 'A `void` function returns no value: it acts through its `out` and `inout` parameters and `discard`. Its call stands as a statement, and Godot refuses it as a value.',
      tsl: 'a GLSL function of type `void`, or of the struct of its `out` and `inout` values',
    },
  ],
};

/** The probes of the built-in chapter: each overload on inputs, not a call of constants. */
const isOverloadProbe = (probe) => !/^(fold|gpu)-call-/.test(probe.name);

/** The built-in functions whose call of constants glslang folds (`Constant.cpp`). */
const FOLDED_FUNCTIONS = [
  'radians',
  'degrees',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'pow',
  'exp',
  'log',
  'exp2',
  'log2',
  'sqrt',
  'inversesqrt',
  'abs',
  'sign',
  'floor',
  'trunc',
  'round',
  'roundEven',
  'ceil',
  'fract',
  'mod',
  'min',
  'max',
  'clamp',
  'mix',
  'step',
  'smoothstep',
  'isnan',
  'isinf',
  'length',
  'distance',
  'dot',
  'cross',
  'normalize',
  'reflect',
  'refract',
  'faceforward',
  'outerProduct',
  'lessThan',
  'greaterThan',
  'lessThanEqual',
  'greaterThanEqual',
  'equal',
  'notEqual',
  'any',
  'all',
  'not',
];

/** The built-in functions of values whose call of constants glslang leaves to the GPU. */
const GPU_FUNCTIONS = [
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'matrixCompMult',
  'transpose',
  'determinant',
  'inverse',
];

const FOLDING_CHAPTER = {
  file: 'folding.md',
  title: 'Calls of constants',
  intro: `A call of a built-in function whose arguments are all constants, such as \`sin(vec2(1.5))\`, never reaches the GPU in Godot. glslang, the GLSL compiler of Godot, folds the call on the CPU in double precision and rounds the result to a float once (\`Constant.cpp\`). The transpiler folds the same calls with the same formulas (\`glslangCalls.ts\`) and writes the result as a TSL constant node. A call that reads a parameter or a variable is not folded on either side.

glslang has its own formulas, and the transpiler keeps them: \`round(-2.5)\` is -2, \`sign(-0.0)\` is +0, \`sign\` of NaN is 1, \`min(NaN, 1.0)\` is NaN, and \`lessThanEqual\` of NaN is true. A fold rounds once from double precision, where the GPU rounds after each step, so \`length(vec3(0.1, 0.2, 0.3))\` and \`degrees(1.2345)\` differ from the GPU in the last bit.

The browser's compiler folds some of these calls itself, to the same bits, so the probe of such a call is equal without the transpiler's fold too. The transpiler folds every call glslang folds, because another browser's compiler can fold it otherwise or not at all.`,
  sections: [
    {
      heading: 'Calls glslang folds',
      rows: functionRows(FOLDED_FUNCTIONS),
      what: 'glslang folds a call of constants of each of these functions, of floats, ints, uints and bools, and of a scalar argument that stands for every lane. The derivatives `dFdx`, `dFdy` and `fwidth` fold to 0. Each probe holds values where the fold and the GPU give different bits, or an edge where glslang has its own formula.',
      tsl: 'float(0.5235987755982988)',
      probes: (probe) => probe.name.startsWith('fold-call-'),
    },
    {
      heading: 'Calls glslang leaves to the GPU',
      rows: functionRows(GPU_FUNCTIONS),
      what: "glslang folds no call of the hyperbolic functions, `matrixCompMult`, `transpose`, `determinant` or `inverse`, so the GPU computes them. One side's compiler can fold such a call instead, and two kinds of difference follow. Inside the domain, the fold differs from the GPU in the last bits: Godot's driver folds `sinh` and `cosh`, the browser's compiler folds `tanh`, `acosh`, `atanh` and `inverse`, and both fold `asinh`, to other values. Outside the domain, or near the float range, the browser's compiler folds the call to a number where the GPU gives NaN or infinity: `atanh(92.167)`, `acosh(0.866)` and the inverse of a singular matrix to 0, and `cosh(89.152)` to a finite value. Each probe of a constant has a probe of the same value through the parameter, such as `sinh(a + 0.899)` on the input 0. No compiler can fold that one, so it gives the GPU's value on both sides and is bit-equal.",
      tsl: 'sinh(a)',
      probes: (probe) => probe.name.startsWith('gpu-call-'),
    },
  ],
};

const BUILT_IN_FUNCTIONS_CHAPTER = {
  file: 'built-in-functions.md',
  title: 'Built-in functions',
  intro: `The built-in functions of every shader type that compute on values: the trigonometric, hyperbolic, exponential, common, geometric, matrix and vector relational functions of Godot's \`builtin_func_defs\`. Godot writes each call into its GLSL as the GLSL function of the same name. The transpiler builds the three/tsl node of the same function, and a composite of TSL nodes for the seven forms three/tsl has no function for: \`roundEven\`, \`modf\`, \`isnan\`, \`isinf\`, \`matrixCompMult\`, \`outerProduct\` and \`mix\` with a \`bvec\` blend. A probe of each overload draws it on zero, negative, large, NaN and infinite inputs, and \`pnpm test:shaders:gpu\` compares the bits with Godot's.

Godot picks the first overload in its table whose argument types fit. A scalar constant converts to the argument type where Godot converts it: \`max(a, 1)\` with a \`float\` \`a\` is \`max(a, 1.0)\`. Godot refuses a whole array as an argument and arguments of no overload, with the message \`Invalid arguments for the built-in function\`. A built-in name calls the built-in, before any function of the shader. The out argument of \`modf\` must be a variable, an array element or a member that is not of a constant.

A call of constants alone never reaches the GPU in Godot: glslang folds it on the CPU, and [Calls of constants](folding.md) shows how the transpiler does the same.

Two forms differ from Godot, each with its cause in \`tests/probes/knownProbeDifferences.mjs\`. \`min\`, \`max\` and \`clamp\` of a vector and a float give +0 for a -0 or a subnormal lane where Godot keeps it, in 1 to 3 lanes of a probe. Godot leaves the out argument of \`modf\` unwritten when nothing reads the call's value.`,
  sections: [
    {
      heading: 'Angles and trigonometry',
      rows: functionRows(['radians', 'degrees', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan']),
      what: '`radians` and `degrees` convert an angle, and `sin`, `cos`, `tan`, `asin`, `acos` and `atan` work in radians, lane by lane. `atan(y, x)` gives the angle of the point `(x, y)`, from -π to π.',
      tsl: 'sin(a)',
      probes: isOverloadProbe,
    },
    {
      heading: 'Hyperbolic functions',
      rows: functionRows(['sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh']),
      what: '`sinh`, `cosh`, `tanh` and their inverses `asinh`, `acosh` and `atanh`, lane by lane.',
      tsl: 'sinh(a)',
      probes: isOverloadProbe,
    },
    {
      heading: 'Exponential functions',
      rows: functionRows(['pow', 'exp', 'log', 'exp2', 'log2', 'sqrt', 'inversesqrt']),
      what: '`pow(x, y)`, `exp`, `log`, `exp2`, `log2`, `sqrt` and `inversesqrt`, lane by lane. GLSL leaves the result of `pow` of a negative `x`, `log` of a negative value and `sqrt` of a negative value undefined, so the probe shows what the GPU gives.',
      tsl: 'pow(a, b)',
      probes: isOverloadProbe,
    },
    {
      heading: 'Rounding and the parts of a float',
      rows: functionRows([
        'abs',
        'sign',
        'floor',
        'trunc',
        'round',
        'roundEven',
        'ceil',
        'fract',
        'mod',
        'modf',
      ]),
      what: '`abs` and `sign` of a float or an int, and `floor`, `trunc`, `round`, `roundEven`, `ceil` and `fract`. `mod(x, y)` is `x - y * floor(x / y)`. `modf(x, whole)` returns the fraction of `x` and writes its whole part to `whole`, a place the call writes as an `out` argument. three/tsl has neither, so the transpiler builds `roundEven` lane by lane as `floor(x) + mod(floor(x), 2)` at a half and `round(x)` elsewhere, and `modf` as `trunc(x)` into the place and `x - trunc(x)` as the result.',
      tsl: 'floor(a)',
      probes: isOverloadProbe,
    },
    {
      heading: 'Limits and blends',
      rows: functionRows(['min', 'max', 'clamp', 'mix', 'step', 'smoothstep']),
      what: "`min`, `max` and `clamp` of floats, ints and uints, with a scalar second and third argument for a vector. `mix(a, b, t)` blends by a float or a vector `t`, and by a `bvec` `t` picks each lane of `b` where `t` is true. three's `mix` casts a `bvec` to a float, so the transpiler builds that form as a `select` for each lane. `step(edge, x)` is 0 under the edge and 1 from it, and `smoothstep` blends between two edges on a cubic curve. The transpiler calls `smoothstep` lane by lane where the step is between 0 and 1, and saturates any other step as Vulkan does: equal edges give a NaN step, which a native call can keep and Godot's frame shows as 0.",
      tsl: 'clamp(a, b, c)',
      probes: isOverloadProbe,
    },
    {
      heading: 'NaN and infinity',
      rows: functionRows(['isnan', 'isinf']),
      what: '`isnan(x)` is true for a NaN lane, and `isinf(x)` for an infinite lane. three/tsl has neither, so the transpiler builds `isnan(x)` as `notEqual(x, x)` and `isinf(x)` as `equal(abs(x), infinity)`.',
      tsl: 'notEqual(x, x)',
      probes: isOverloadProbe,
    },
    {
      heading: 'Geometric functions',
      rows: functionRows([
        'length',
        'distance',
        'dot',
        'cross',
        'normalize',
        'reflect',
        'refract',
        'faceforward',
      ]),
      what: '`length`, `distance`, `dot` and `cross` of vectors, `normalize`, and the reflection of a direction from a normal, `reflect(i, n)`, its refraction by a ratio, `refract(i, n, eta)`, and `faceforward(n, i, nref)`, `n` turned to face away from `i`.',
      tsl: 'dot(a, b)',
      probes: isOverloadProbe,
    },
    {
      heading: 'Matrix functions',
      rows: functionRows(['matrixCompMult', 'outerProduct', 'transpose', 'determinant', 'inverse']),
      what: '`matrixCompMult(a, b)` multiplies element by element, `outerProduct(c, r)` gives the matrix whose column `j` is `c * r[j]`, and `transpose`, `determinant` and `inverse` of a square matrix. GLSL leaves the inverse of a singular matrix undefined. three/tsl has no `matrixCompMult` or `outerProduct`, so the transpiler builds each column from TSL nodes.',
      tsl: 'inverse(m)',
      probes: isOverloadProbe,
    },
    {
      heading: 'Vector relational functions',
      rows: functionRows([
        'lessThan',
        'greaterThan',
        'lessThanEqual',
        'greaterThanEqual',
        'equal',
        'notEqual',
        'any',
        'all',
        'not',
      ]),
      what: '`lessThan`, `greaterThan`, `lessThanEqual`, `greaterThanEqual`, `equal` and `notEqual` compare lane by lane and give a `bvec`. `any` is true when a lane is true, `all` when every lane is, and `not` inverts each lane.',
      tsl: 'lessThan(a, b)',
      probes: isOverloadProbe,
    },
  ],
};

const BIT_FUNCTIONS_CHAPTER = {
  file: 'bit-functions.md',
  title: 'Integer, bit and derivative functions',
  intro: `The built-in functions of Godot's \`builtin_func_defs\` that read the bits of a value, pack and unpack, count and move bits, give carries and wide products, split a float into its fraction and exponent, and take a derivative. Godot marks most of them \`high_end\`: its Compatibility renderer refuses each with the message \`Built-in function "%s(%s)" is only supported on high-end platforms.\` (\`shader_language.cpp:3657\`), and Forward+ and Mobile pass them to the GPU. GLSL ES 3.0, which WebGL 2 runs, has the bits of a float, the 2x16 packs and the plain derivatives. The transpiler builds each other function from the integer and float operations GLSL ES 3.0 has, to the bits GLSL 4.50 defines.

\`fma\` and the coarse and fine derivatives have no exact form in GLSL ES 3.0, so the transpiler draws each with its nearest form, on WebGL 2 only: \`fma(a, b, c)\` as \`a * b + c\`, and \`dFdxCoarse\` and \`dFdxFine\` as \`dFdx\`, and so on for \`dFdy\` and \`fwidth\`. WebGPU has the exact functions, but three's TSL does not expose them. On the test driver every probe of these forms is bit-equal with Godot, so the difference below could not be shown there.`,
  sections: [
    {
      heading: 'The bits of a float',
      rows: functionRows(['floatBitsToInt', 'floatBitsToUint', 'intBitsToFloat', 'uintBitsToFloat']),
      what: '`floatBitsToInt` and `floatBitsToUint` give the bits of each float lane as an int or a uint, and `intBitsToFloat` and `uintBitsToFloat` give the float of the bits.',
      tsl: 'floatBitsToUint(a)',
    },
    {
      heading: 'Pack and unpack',
      rows: functionRows([
        'packHalf2x16',
        'packUnorm2x16',
        'packSnorm2x16',
        'packUnorm4x8',
        'packSnorm4x8',
        'unpackHalf2x16',
        'unpackUnorm2x16',
        'unpackSnorm2x16',
        'unpackUnorm4x8',
        'unpackSnorm4x8',
      ]),
      what: 'Each pack function writes the lanes of a vector into one uint, as 16-bit halves or as 16-bit or 8-bit fixed-point values, and each unpack function reads them back. GLSL ES 3.0 has no 4x8 forms, so three writes a GLSL function of its own for each.',
      tsl: 'packHalf2x16(a)',
    },
    {
      heading: 'Bit counts and bit fields',
      rows: functionRows([
        'bitCount',
        'findLSB',
        'findMSB',
        'bitfieldReverse',
        'bitfieldExtract',
        'bitfieldInsert',
      ]),
      what: '`bitCount` counts the set bits of each lane, `findLSB` and `findMSB` give the index of the lowest and highest set bit or -1 for none, and `findMSB` of a negative int gives its highest clear bit. `bitfieldReverse` reverses the bits, `bitfieldExtract(value, offset, bits)` reads a field of `bits` bits from `offset`, with its sign for an int, and `bitfieldInsert(base, insert, offset, bits)` writes one. GLSL leaves a field past bit 31, or a negative offset or count, undefined, so the transpiler gives no promise for one. Random programs draw an offset and a count of 0 to 16 each, and the probes check the defined edges: the whole word (offset 0, 32 bits), the top bit (offset 31, 1 bit) and an empty field at the top (offset 32, 0 bits).',
      tsl: 'shiftRight(shiftLeft(shiftRight(value, offset), room), room)',
    },
    {
      heading: 'Carries and wide products',
      rows: functionRows(['uaddCarry', 'usubBorrow', 'umulExtended', 'imulExtended']),
      what: '`uaddCarry(x, y, carry)` gives the wrapped sum and writes 1 to `carry` where it wrapped, and `usubBorrow` does the same for a difference. `umulExtended(x, y, msb, lsb)` and `imulExtended` write the high and the low 32 bits of the 64-bit product, and give nothing, so a program calls them as a statement and reads `msb` and `lsb` after it. The transpiler builds the high half from products of 16-bit halves.',
      tsl: 'add(x, y), lessThan(sum, x)',
    },
    {
      heading: 'Fused multiply-add',
      rows: functionRows(['fma']),
      what: "`fma(a, b, c)` gives `a * b + c`. GLSL gives it the precision of `a * b + c`, and a GPU may round the product before the sum or not. GLSL ES 3.0 has no `fma`, so on WebGL 2 the transpiler writes `a * b + c`, which the driver may fuse. Godot's `fma` on the test driver rounds twice, as `a * b + c` does there, so the probe is bit-equal on rows built to tell the two roundings apart.",
      tsl: 'add(mul(a, b), c)',
    },
    {
      heading: 'Fraction and exponent',
      rows: functionRows(['frexp', 'ldexp']),
      what: "`frexp(x, exponent)` gives the fraction of `x`, from 0.5 to 1 in size, and writes its exponent, so that `x` is the fraction times 2 to the exponent. `ldexp(x, exponent)` gives `x` times 2 to the exponent. Godot lists the exponent of `ldexp` as an out argument, so it must be a variable, though the call only reads it. GLSL leaves `frexp` of an infinity or a NaN, and an `ldexp` past the float range, undefined. The transpiler splits a subnormal from its bits, so a GPU that reads subnormals as zero still gives the fraction and exponent GLSL defines: 1e-40 is `0.545 * 2^-132`. Godot's test driver gives the unnormalised bits `0x3f0116c2` with exponent 0, a listed difference. `ldexp` gives GLSL's value from -278 to 277: `ldexp(3e38, -253)` is `0x00e1b1e6`, where Godot's test driver gives 0. At -252, -251 and -250 both sides are equal. The inferred cause, not read from Mesa's source, is a split of the exponent into halves that flushes 2^-127. It is a listed difference.",
      tsl: 'uintBitsToFloat(sign | fraction << shift | 0x3f000000)',
    },
    {
      heading: 'Derivatives',
      rows: functionRows([
        'dFdx',
        'dFdy',
        'fwidth',
        'dFdxCoarse',
        'dFdxFine',
        'dFdyCoarse',
        'dFdyFine',
        'fwidthCoarse',
        'fwidthFine',
      ]),
      what: "`dFdx` and `dFdy` give the difference of a value between neighbouring pixels across and down the screen, and `fwidth` the sum of their sizes. A GPU computes them for each block of 2 by 2 pixels: a coarse derivative takes one difference for the block, and a fine one a difference for each row or column. GLSL ES 3.0 has only the plain forms, which the GPU runs as either, so on WebGL 2 the coarse and fine forms draw as the plain ones. Godot's driver on the test machine runs coarse as fine, so the probes cannot show it. On a 16 by 16 target of `x * x * (y + 0.37)`, a true coarse `dFdx` in the second row of a block is 1.74 where the fine one is 3.74. A probe draws one row of pixels, so `dFdy` is 0 on both sides. The browser's compiler, ANGLE, writes each derivative as `dFdx * r.x + dFdy * r.y` for its screen rotation (`RewriteDfdy.cpp`), so a -0, infinite or NaN neighbour gives +0 or NaN where Godot gives -0, infinity or 0.",
      tsl: 'dFdx(a)',
    },
  ],
};

/** A section's rows: each of `names` in `stage` of a canvas_item shader. */
const canvasRows =
  (stage, ...names) =>
  (row) =>
    names.some((name) => row.id === `canvas_item.${stage}.${name}`);

/** A section's rows: each of `modes` of a canvas_item shader. */
const canvasModes =
  (...modes) =>
  (row) =>
    modes.some((mode) => row.id === `canvas_item render_mode ${mode}`);

const CANVAS_CHAPTER = {
  file: 'canvas.md',
  title: 'Canvas items',
  contents: "Godot's default canvas shader on a rect, a primitive, a polygon, a mesh and a nine-patch",
  intro:
    "A shader of `shader_type canvas_item` draws a 2D item. Godot links it into its canvas template, `canvas.glsl`, in the variant of the item's draw: a rect, a nine-patch, a primitive or a mesh with attributes, and the primitive and the mesh again as points. `transpileCanvasItem(text)` links the shader once, and `draw(variant)` gives the material of each variant, with its own uniforms and textures. Godot's default canvas shader, `DEFAULT_CANVAS_SHADER`, is the text with empty slots that draws an item with no material.\n\n" +
    "Each draw reads the item's transform, its final modulate and the render target's colour mode as a `CanvasItemDraw`. `writeCanvasBindings(draw, frame)` writes the template's `CanvasData` block from the render target's size, the canvas transform, the CanvasModulate colour, the time, the pixel snap and the colour mode. When the target shows Godot's viewport inside a larger area, `frame.viewport`, a `TargetViewport`, gives the viewport's top-left in target pixels, its size in viewport pixels, and target pixels per viewport pixel. `SCREEN_UV`, `SCREEN_PIXEL_SIZE`, `FRAGCOORD` and `POINT_SIZE` then count the viewport. Without it they count the whole target. `CANVAS_BINDINGS` names the line of Godot's C++ behind each one. `CanvasTextureBinding` binds the item's texture with the item's filter and repeat, or Godot's white default texture, and returns the texel size it writes. Each draw is one pass with Godot's mix blend, no cull and no depth.\n\n" +
    "A rect and a nine-patch draw as Godot's quad batch does. `textureRectRegion(rect, source, modulate, { transpose, clipUv })` is the rect command of `draw_texture_rect_region`: a negative size flips that axis. `rectInstanceData(command, item, texelSize)` and `ninePatchInstanceData(command, item, texelSize)` write Godot's 128-byte `InstanceData` record. `quadBatchGeometry(records)` gives the instanced quad that reads each record as the attributes `attrib_A` to `attrib_H`.\n\n" +
    "A primitive of `draw_primitive` draws as Godot's primitive batch does. `primitiveCommand(points, colors, uvs)` repeats the first colour for a point with none. `primitiveInstanceData(command, item)` writes one record for a point, a line or a triangle, and two for a quad, with each colour in half floats. `primitiveDraw(pointCount)` names the variant and the primitive, and `primitiveBatchGeometry(records, pointCount)` gives the geometry. `primitiveObject(primitive, geometry, material)` gives the three.js object that draws it: points, lines, a line strip, triangles or a triangle strip. `primitiveBatchObject(draw, records, pointCount)` gives the object of the draw's variant in one call.\n\n" +
    "A polygon and a mesh surface draw through the attributes variant, one draw each. `polygonCommand(points, colors, uvs)` cuts an outline into triangles, as `draw_polygon` does, and `triangleArrayCommand(indices, points, colors, uvs)` takes the triangles of a Polygon2D. `attributesGeometry(arrays, draw)` writes the vertex arrays, with Godot's default white colour and zero UV for a missing array. `polygonConstants(item)` and `meshConstants(item, { transform, modulate })` give the push constants, and `attributesObject(draw, geometry, primitive, constants)` writes them before each draw of the object.\n\n" +
    "A viewport with `use_hdr_2d` keeps colours linear. Set `usesLinearColors` on the frame, the item and the texture state: the template then turns the vertex colours linear, Godot's C++ turns the modulate colours linear, and the texture reads through its sRGB view. Without it, the texels and the colours reach the frame as they are stored.\n\n" +
    "A draw that a 2D light reaches is lit with `specialiseCanvasDraw(draw, { useLighting: true })`. `pointLightRow(placement)` and `directionalLightRow(placement)` give a light's row of `light_array` as Godot fills it. `new CanvasLightsBlock(lights).write(rows, directionalCount, shadowAtlas)` writes the rows of one canvas layer into a uniform block of `lights` lights, directional rows first, and returns the frame. `shadowAtlas` is the `{ texture, size }` of the 2D shadow atlas, with a null texture while no light casts a shadow. `bindCanvasLightsEachDraw(draw, framesOf)` points each lit draw at that frame. `itemLightBitsIn(frame, ordinals, shadowMasked)` gives the light count and indices of an item, and its shadow-masked bit for each ordinal in `shadowMasked`: the lights whose `item_shadow_mask` meets the item's light mask. `writeDrawLights(draw, bits)` writes them into the draw's `Params`, so each draw holds one item's lights. A PointLight2D's texture is read from Godot's decal atlas, which `CanvasTextureBinding.bind(texture, state, maps, lightAtlas)` binds. A light that casts a shadow reads Godot's 2D shadow atlas. `CanvasShadowAtlas(size)` draws it through `canvas_occlusion.glsl`: inside `drawing(renderer, work)`, `setOccluders(occluders)` takes each LightOccluder2D's `occluderGeometry(edges)`, cull mode and transform in viewport pixels, and `drawPositional` and `drawDirectional` draw one light's rows each. `lightShadowRow(shadow, { color, smooth }, size)` gives the shadow fields of that light's row.\n\n" +
    "A user's `canvas_item` shader links into the same template: `vertex()` fills the slot after the template reads the command's vertex, UV and colour, and `fragment()` fills the slot after the template samples the texture. Each built-in reads as the template's local for it. A shader's `render_mode` blend word sets the material's blend state, and `blend_disabled` blends nothing. Give `transpileCanvasItem` the option `rows: 'godot'` for a render target whose GL row 0 is Godot's top row, as the previewer's 2D frame is: the clip y and `FRAGCOORD` then keep Godot's direction.",
  sections: [
    {
      heading: '`COLOR` and `UV` in `fragment()`',
      rows: canvasRows('fragment', 'COLOR', 'UV'),
      what: "`COLOR` starts as the vertex colour times the texture's texel at `UV`, and `fragment()` writes the colour the item blends. `UV` is the texture coordinate, read only: the rect's source in 0 to 1, clamped half a texel inside a region with `clipUv` (`canvas.glsl:292-297`).",
      tsl: "the template's locals `color` and `uv`",
    },
    {
      heading: '`TEXTURE` and `TEXTURE_PIXEL_SIZE` in `fragment()`',
      rows: canvasRows('fragment', 'TEXTURE', 'TEXTURE_PIXEL_SIZE'),
      what: "`TEXTURE` is the item's texture with the item's filter and repeat, or Godot's white default texture. `TEXTURE_PIXEL_SIZE` is one over the texture's size in texels (`renderer_canvas_render_rd.cpp:1791-1792`).",
      tsl: "the template's texture `color_texture` and the record's texel size",
    },
    {
      heading: '`VERTEX` in `fragment()`',
      rows: canvasRows('fragment', 'VERTEX'),
      what: "`VERTEX` in `fragment()` is the pixel's place after the item's transform and the canvas transform, in the render target's pixels (`canvas.glsl:290-296`, `canvas.glsl:572`).",
      tsl: "the template's local `vertex`, from the varying `uv_vertex_interp.zw`",
    },
    {
      heading: '`FRAGCOORD`',
      rows: canvasRows('fragment', 'FRAGCOORD'),
      what: "`FRAGCOORD` is the pixel's window coordinate, with y down from the render target's top row, as Godot's Vulkan frame counts it (`renderer_canvas_render_rd.cpp:1799`).",
      tsl: "`screenCoordinate`, counted from the top row for a target of Godot's rows. It subtracts the viewport's top-left in the target and divides by the viewport's pixel scale, since a previewer draws Godot's viewport inside a larger target",
    },
    {
      heading: '`SCREEN_UV` and `SCREEN_PIXEL_SIZE`',
      rows: canvasRows('fragment', 'SCREEN_UV', 'SCREEN_PIXEL_SIZE'),
      what: "`SCREEN_PIXEL_SIZE` is one over the render target's size in pixels. `SCREEN_UV` is `FRAGCOORD.xy` times it, from 0 to 1 across the target (`canvas.glsl:684-688`).",
      tsl: "the template's local `screen_uv` and the block member `canvas_data.screen_pixel_size`, which holds one over the viewport's size, not the WebGL target's",
    },
    {
      heading: '`REGION_RECT`',
      rows: canvasRows('fragment', 'REGION_RECT'),
      what: "`REGION_RECT` is the rect's source region in uv: its corner, then its size. A primitive, a polygon and a mesh read the whole texture, `(0, 0, 1, 1)` (`canvas.glsl:575-579`).",
      tsl: "the template's local `region_rect`",
    },
    {
      heading: '`NORMAL`, `NORMAL_MAP` and `NORMAL_MAP_DEPTH`',
      rows: canvasRows('fragment', 'NORMAL', 'NORMAL_MAP', 'NORMAL_MAP_DEPTH'),
      what: "`NORMAL` starts as the item's normal texture at `UV`, or `(0, 0, 1)` with none. After `fragment()`, a written `NORMAL_MAP` replaces it, mixed from `(0, 0, 1)` by `NORMAL_MAP_DEPTH` (`canvas.glsl:654-705`). Only a 2D light reads the normal.",
      tsl: "the template's locals `normal`, `normal_map` and `normal_map_depth`",
    },
    {
      heading: '`NORMAL_TEXTURE`, `SPECULAR_SHININESS_TEXTURE` and `SPECULAR_SHININESS`',
      rows: canvasRows('fragment', 'NORMAL_TEXTURE', 'SPECULAR_SHININESS_TEXTURE', 'SPECULAR_SHININESS'),
      what: "`NORMAL_TEXTURE` and `SPECULAR_SHININESS_TEXTURE` are the item's CanvasTexture maps, or Godot's default normal and white textures. `SPECULAR_SHININESS` is the specular texture at `UV` times the item's specular colour and shininess (`canvas.glsl:667-682`).",
      tsl: "the template's textures `normal_texture` and `specular_texture`, and its local `specular_shininess`",
    },
    {
      heading: '`LIGHT_VERTEX` and `SHADOW_VERTEX`',
      rows: canvasRows('fragment', 'LIGHT_VERTEX', 'SHADOW_VERTEX'),
      what: '`LIGHT_VERTEX` starts as `vec3(VERTEX, 0.0)` and `SHADOW_VERTEX` as `VERTEX`. A 2D light reads the first for its direction and the second for its shadow (`canvas.glsl:690-691`).',
      tsl: "the template's locals `light_vertex` and `shadow_vertex`",
    },
    {
      heading: '`texture_sdf`, `texture_sdf_normal`, `sdf_to_screen_uv` and `screen_uv_to_sdf`',
      rows: (row) =>
        /^canvas_item\.(fragment|light)\.(texture_sdf|texture_sdf_normal|sdf_to_screen_uv|screen_uv_to_sdf)\(vec2\)$/.test(
          row.id
        ),
      what: "The functions read the canvas's signed distance field: the distance in SDF pixels to the nearest LightOccluder2D with `sdf_collision`, negative inside one (`canvas.glsl:366-397`). `CanvasSdf` draws the occluders over the viewport grown by `sdf_oversize` and runs Godot's jump flood at `sdf_scale` (`texture_storage.cpp:4272-4345`). The flood's process images are `RG32I`, and the field is half float rounded to the steps of Godot's `r16_snorm`, as WebGL 2 renders into neither `rg16i` from ints nor `r16_snorm`. Before a field exists, `texture_sdf` reads Godot's zero texture (`texture_storage.cpp:4127-4142`).",
      tsl: "the template's functions over its texture `sdf_texture` and the members `sdf_to_tex`, `screen_to_sdf`, `sdf_to_screen` and `tex_to_sdf` of `canvas_data`",
    },
    {
      heading: '`AT_LIGHT_PASS`',
      rows: (row) =>
        row.id === 'canvas_item.vertex.AT_LIGHT_PASS' || row.id === 'canvas_item.fragment.AT_LIGHT_PASS',
      what: "`AT_LIGHT_PASS` is always false: Godot draws an item's lights in the item's one pass (`renderer_canvas_render_rd.cpp:1784`).",
      tsl: '`false`',
    },
    {
      heading: '`LIGHT`, `LIGHT_COLOR`, `LIGHT_ENERGY` and `COLOR` in `light()`',
      rows: canvasRows('light', 'LIGHT', 'LIGHT_COLOR', 'LIGHT_ENERGY', 'COLOR'),
      what: "`light()` runs once for each light that reaches the pixel, and `LIGHT` starts at zero (`canvas.glsl:416`). The light's blend mode then adds, subtracts or mixes `LIGHT` into the colour by its alpha (`canvas.glsl:760`, `canvas.glsl:847`). `LIGHT_COLOR` is a directional light's colour with its alpha times its energy, or a PointLight2D's texel times its colour. `LIGHT_ENERGY` is that alpha times energy. `COLOR` is the colour `fragment()` wrote, before the CanvasModulate colour (`canvas.glsl:736`, `canvas.glsl:791`).",
      tsl: "the parameters `light_color`, `light_energy` and `color` of the template's `light_compute`, and its local `light`",
    },
    {
      heading: '`LIGHT_DIRECTION` and `LIGHT_IS_DIRECTIONAL`',
      rows: canvasRows('light', 'LIGHT_DIRECTION', 'LIGHT_IS_DIRECTIONAL'),
      what: "`LIGHT_DIRECTION` points from the pixel toward the light. For a directional light it is the light's direction lifted toward the viewer by its height (`canvas.glsl:419-424`). `LIGHT_IS_DIRECTIONAL` is true in the call for a directional light.",
      tsl: 'the local `light_direction` and the parameter `is_directional` of `light_compute`',
    },
    {
      heading: '`LIGHT_POSITION` and `LIGHT_VERTEX` in `light()`',
      rows: canvasRows('light', 'LIGHT_POSITION', 'LIGHT_VERTEX'),
      what: "`LIGHT_POSITION` is a PointLight2D's place in the render target's pixels with its height as z, or zero for a directional light (`canvas.glsl:421`). `LIGHT_VERTEX` is the `LIGHT_VERTEX` that `fragment()` left.",
      tsl: 'the parameters `light_position` and `light_vertex` of `light_compute`',
    },
    {
      heading: '`NORMAL` and `SPECULAR_SHININESS` in `light()`',
      rows: canvasRows('light', 'NORMAL', 'SPECULAR_SHININESS'),
      what: "`NORMAL` is the normal after `fragment()`, turned by the item's transform and the canvas transform (`canvas.glsl:707-712`). `SPECULAR_SHININESS` is the value `fragment()` left.",
      tsl: 'the parameters `normal` and `specular_shininess` of `light_compute`',
    },
    {
      heading: '`SCREEN_UV` and `FRAGCOORD` in `light()`',
      rows: canvasRows('light', 'SCREEN_UV', 'FRAGCOORD'),
      what: "Each is the pixel's place, as in `fragment()` (`renderer_canvas_render_rd.cpp:1796-1799`).",
      tsl: "the parameter `screen_uv` of `light_compute`, and the pixel's window coordinate as in `fragment()`",
    },
    {
      heading: '`UV`, `TEXTURE` and `TEXTURE_PIXEL_SIZE` in `light()`',
      rows: canvasRows('light', 'UV', 'TEXTURE', 'TEXTURE_PIXEL_SIZE'),
      what: "Each is the value of `fragment()`: `UV` as `fragment()` left it, and the item's texture and its texel size (`renderer_canvas_render_rd.cpp:1774`, `renderer_canvas_render_rd.cpp:1791-1792`).",
      tsl: "the parameter `uv` of `light_compute`, the texture `color_texture` and the record's texel size",
    },
    {
      heading: '`SHADOW_MODULATE`',
      rows: canvasRows('light', 'SHADOW_MODULATE'),
      what: '`SHADOW_MODULATE` starts at one and tints the shadow colour of a light that casts a shadow (`canvas.glsl:541`). With no shadow it changes nothing.',
      tsl: 'the parameter `shadow_modulate` of `light_compute`',
    },
    {
      heading: '`POINT_COORD` in `light()`',
      rows: canvasRows('light', 'POINT_COORD'),
      what: '`POINT_COORD` is the place in the point, as in `fragment()` (`renderer_canvas_render_rd.cpp:1800`).',
      tsl: 'the same point coordinate as in `fragment()`',
    },
    {
      heading: '`VERTEX`, `UV` and `COLOR` in `vertex()`',
      rows: canvasRows('vertex', 'VERTEX', 'UV', 'COLOR'),
      what: "`VERTEX` is the vertex in the item's local pixels, `UV` its texture coordinate and `COLOR` its colour times the final modulate. After `vertex()`, the template moves `VERTEX` by the item's transform and the canvas transform (`canvas.glsl:268-300`).",
      tsl: "the template's locals `vertex`, `uv` and `color`",
    },
    {
      heading: '`MODEL_MATRIX`, `CANVAS_MATRIX` and `SCREEN_MATRIX`',
      rows: canvasRows('vertex', 'MODEL_MATRIX', 'CANVAS_MATRIX', 'SCREEN_MATRIX'),
      what: "`MODEL_MATRIX` is the item's transform to the canvas, `CANVAS_MATRIX` the canvas transform to the render target's pixels, and `SCREEN_MATRIX` the pixels to clip space (`renderer_canvas_render_rd.cpp:1777-1779`).",
      tsl: "the template's local `model_matrix` and the block members `canvas_data.canvas_transform` and `canvas_data.screen_transform`",
    },
    {
      heading:
        '`VERTEX_ID`, `INSTANCE_ID`, `INSTANCE_CUSTOM`, `CUSTOM0`, `CUSTOM1` and `TEXTURE_PIXEL_SIZE` in `vertex()`',
      rows: canvasRows(
        'vertex',
        'VERTEX_ID',
        'INSTANCE_ID',
        'INSTANCE_CUSTOM',
        'CUSTOM0',
        'CUSTOM1',
        'TEXTURE_PIXEL_SIZE'
      ),
      what: "`VERTEX_ID` and `INSTANCE_ID` are the draw's vertex and instance index: a quad batch draws one instance for each rect. `INSTANCE_CUSTOM` is a MultiMesh instance's custom data, and `CUSTOM0` and `CUSTOM1` a mesh's custom arrays, each zero with none (`canvas.glsl:139-188`). `attributesGeometry` takes them as `customs`, four lanes a vertex. It binds only those in the draw's `customsRead`, as `canvas.glsl:12-18` declares no other.",
      tsl: "`vertexIndex`, `instanceIndex` and the template's locals `instance_custom`, `custom0` and `custom1`",
    },
    {
      heading: '`POINT_SIZE` and `POINT_COORD`',
      rows: (row) =>
        row.id === 'canvas_item.vertex.POINT_SIZE' || row.id === 'canvas_item.fragment.POINT_COORD',
      what: "A point of a one-point primitive or of a mesh of `PRIMITIVE_POINTS` draws in a points variant, which writes `POINT_SIZE` as the point's size in pixels, 1 when `vertex()` leaves it (`canvas.glsl:268, 300-302`). `POINT_COORD` runs from 0 to 1 across the point, with y down (`renderer_canvas_render_rd.cpp:1800`). three's node shaders write a size of 1 to every point, so a shader that names `POINT_SIZE` draws each point as an instance of six vertices, at the corners of a square of `POINT_SIZE` pixels: `CanvasDraw.emulatesPoints` is then true. `attributesObject` and `primitiveBatchObject` build that draw. A size below 1, 0 or a negative size draws as 1 pixel, as Vulkan draws it.",
      tsl: "`devicePoints`: the square's corner of `vertexIndex` and a varying of it for `gl_PointCoord`, or three's `pointUV` turned for a point of 1 pixel",
    },
    {
      heading: '`PI`, `TAU` and `E`',
      rows: canvasRows('constants', 'PI', 'TAU', 'E'),
      what: 'Each constant is the number that Godot writes in the text of the shader (`renderer_canvas_render_rd.cpp:1781-1783`).',
      tsl: 'a float literal',
    },
    {
      heading: '`TIME`',
      rows: canvasRows('global', 'TIME'),
      what: "`TIME` is the shader time in seconds, with the same sum and wrap as a sky's `TIME`. `writeCanvasBindings(draw, { time })` writes it (`renderer_canvas_render_rd.cpp:1780`).",
      tsl: 'the block member `canvas_data.time`',
    },
    {
      heading: '`skip_vertex_transform` and `world_vertex_coords`',
      rows: canvasModes('skip_vertex_transform', 'world_vertex_coords'),
      what: "`skip_vertex_transform` leaves the item's transform to `vertex()`. `world_vertex_coords` moves `VERTEX` by the item's transform before `vertex()` instead of after (`canvas.glsl:270-283`).",
      tsl: "the template's defines `SKIP_TRANSFORM_USED` and `USE_WORLD_VERTEX_COORDS`",
    },
    {
      heading: '`unshaded` and `light_only`',
      rows: canvasModes('unshaded', 'light_only'),
      what: '`unshaded` leaves out the CanvasModulate colour and the 2D lights. `light_only` draws the item only where a 2D light reaches it, so with no light it draws nothing (`canvas.glsl:717-721`, `canvas.glsl:861-863`).',
      tsl: "the template's defines `MODE_UNSHADED` and `MODE_LIGHT_ONLY`",
    },
    {
      heading: 'Blend modes',
      rows: canvasModes(
        'blend_mix',
        'blend_add',
        'blend_sub',
        'blend_mul',
        'blend_premul_alpha',
        'blend_disabled'
      ),
      what: "A blend word sets the blend of the item's pass, as on a spatial material. `blend_disabled` writes the colour and its alpha as they are (`renderer_canvas_render_rd.cpp:1502-1516`, `renderer_canvas_render_rd.cpp:1566-1571`).",
      tsl: "the material's blend state from `canvasBlendState(tree)`",
    },
  ],
};

const SKY_CHAPTER = {
  file: 'sky.md',
  title: 'Sky shaders',
  intro:
    "A shader of `shader_type sky` draws a 3D view's background. Godot links it into its sky template, `environment/sky.glsl`: the shader's `sky()` fills the template's code slot, each built-in reads as the template's GLSL for it, and each name of the shader takes Godot's `m_` id. The transpiler links the shader the same way, then transpiles both stages of the template to TSL on a triangle that covers the view. `writeSkyBindings` writes the template's uniforms from the camera, the fog and the directional lights, and `SKY_BINDINGS` names the line of Godot's C++ behind each one.\n\nGodot's three sky materials, ProceduralSkyMaterial, PanoramaSkyMaterial and PhysicalSkyMaterial, each write a sky shader from their properties (`scene/resources/3d/sky_material.cpp`). `skyMaterialShader(className, { properties, textures })` writes the same text, and the uniform values that Godot's setters write, so the material draws as that sky shader: `transpileSky(shader.code)`, then `set` each of `shader.parameters` on the sky's `parameters`. `properties` holds each property the material sets as a Variant, and `textures` names each texture property it sets. `shader.textureUniforms` names the uniform that samples each texture property. The previewer draws each of the three materials this way, so a sky material and a sky shader draw through one path.",
  sections: [
    {
      heading: '`COLOR`',
      rows: (row) => row.id === 'sky.sky.COLOR',
      what: "`COLOR` is the colour `sky()` writes, linear. Godot's sky template holds it in its local `color`, and writes it to the frame after the environment's brightness and fog.",
      tsl: "the template's local `color`",
    },
    {
      heading: '`TIME`',
      rows: (row) => row.id === 'sky.global.TIME',
      what: "`TIME` is the shader time in seconds. Godot adds each frame's step to it before the frame draws, in a double, and wraps it at the project setting `rendering/limits/time/time_rollover_secs`, 3600 by default. `ShaderClock` keeps the same sum and wrap: `advance(step)` before each frame, then `writeSkyBindings({ time })`. A caller that holds `TIME` passes a step of 0.",
      tsl: "the template's uniform `params.time`, which `writeSkyBindings` writes as a float",
    },
    {
      heading: '`EYEDIR`',
      rows: (row) => row.id === 'sky.sky.EYEDIR',
      what: "`EYEDIR` is the unit direction from the camera through the pixel, in world space. Godot's template unprojects the pixel at the far plane with the camera's inverse projection, turns it by the camera's orientation and normalises it (`sky.glsl:211-223`).",
      tsl: "the template's local `cube_normal`",
    },
    {
      heading: '`SKY_COORDS`',
      rows: (row) => row.id === 'sky.sky.SKY_COORDS',
      what: "`SKY_COORDS` is the panorama's uv of `EYEDIR`: x from the angle about Y, y from the angle down from +Y, each from 0 to 1. Godot computes the angles with its own approximations of `atan2` and `acos` (`sky.glsl:178-232`), and the transpiler runs the same approximations.",
      tsl: "the template's local `panorama_coords`",
    },
    {
      heading: '`SCREEN_UV` and `FRAGCOORD`',
      rows: (row) => row.id === 'sky.sky.SCREEN_UV' || row.id === 'sky.sky.FRAGCOORD',
      what: "`SCREEN_UV` is the pixel's place in the view, from 0 to 1, and `FRAGCOORD` is the pixel's window coordinate. Godot's `SCREEN_UV` is the template's `uv`, which it derives from the triangle's `uv_interp` (`sky.glsl:204`).",
      tsl: "the template's local `uv`, and `screenCoordinate` for `gl_FragCoord`",
    },
    {
      heading: '`POSITION`',
      rows: (row) => row.id === 'sky.global.POSITION',
      what: "`POSITION` is the camera's position in world space. `writeSkyBindings` writes it from the camera's world matrix, as `sky.cpp` writes `params.position` from the camera transform.",
      tsl: "the template's uniform `params.position`",
    },
    {
      heading: '`PI`, `TAU` and `E`',
      rows: (row) => /^sky\.constants\./.test(row.id),
      what: 'Godot writes each constant into the shader as the text of `String::num` of its C++ value (`sky.cpp:755-757`): 3.14159265358979, 6.28318530717959 and 2.71828182845905. The transpiler reads the same text as a float.',
      tsl: 'a float constant',
    },
    {
      heading: '`FOG`',
      rows: (row) => row.id === 'sky.sky.FOG',
      what: "`FOG` starts at `vec4(0.0)`. After the scene's fog, Godot mixes the sky's colour toward `FOG.rgb` by `FOG.a` when `FOG.a` is above 0 (`sky.glsl:238`, `:297-298`). `disable_fog` turns off both.",
      tsl: "the template's local `custom_fog`",
    },
    {
      heading: '`LIGHT0_*` to `LIGHT3_*`',
      rows: (row) => /^sky\.global\.LIGHT\d_/.test(row.id),
      what: "Each `LIGHTn_*` reads slot n of the template's `directional_lights` buffer (`sky.cpp:761-780`). Godot fills the slots with the first four DirectionalLight3D nodes of the render's light list whose sky mode is not Light Only, and leaves `ENABLED` false in each slot past the last (`sky.cpp:1054-1112`). `DIRECTION` is the light's +Z axis, `ENERGY` its energy, `COLOR` its linear colour and `SIZE` its angular diameter in radians. A slot past the last light keeps what Godot wrote there last, so only its `ENABLED` is defined: `writeSkyBindings` writes zero there. It writes the slots from the `lights` of its scene.",
      tsl: "the template's uniforms `directional_lights.data.*`",
    },
    {
      heading: 'The half and quarter resolution passes',
      rows: (row) =>
        /^sky\.global\.AT_(HALF|QUARTER)_RES_PASS$|^sky\.sky\.(HALF|QUARTER)_RES_COLOR$|^sky render_mode use_(half|quarter)_res_pass$/.test(
          row.id
        ),
      what: '`use_quarter_res_pass` and `use_half_res_pass` make Godot run `sky()` into a target of a quarter and a half of the screen first, with `AT_QUARTER_RES_PASS` or `AT_HALF_RES_PASS` true (`sky.cpp:1427-1457`). The full pass then reads them as `QUARTER_RES_COLOR` and `HALF_RES_COLOR` at its `uv` (`sky.glsl:251-265`), and the half pass reads the quarter target. A colour with no pass to read is white behind the scene and black in the radiance octmap. `transpileSky` gives each pass as `half` and `quarter` of the sky, and `SkyResolutionPasses` draws them before the full pass.',
      tsl: 'the defines of the template variant, and a render target for each pass',
    },
    {
      heading: '`ALPHA`',
      rows: (row) => row.id === 'sky.sky.ALPHA',
      what: "`ALPHA` starts at 1.0 and goes to the alpha of the pass's colour (`sky.glsl:235`, `:274`). Godot draws the sky with no blending. The half and quarter passes keep it in RGBA16F, outside 0 to 1 too, and a later pass reads it as `HALF_RES_COLOR.a` or `QUARTER_RES_COLOR.a`. Behind the scene the pass writes alpha 0 (`sky.glsl:309-311`).",
      tsl: "the template's local `alpha`",
    },
    {
      heading: '`RADIANCE`',
      rows: (row) => row.id === 'sky.global.RADIANCE',
      what: "A texture call on `RADIANCE` reads the sky's own radiance octmap, as Godot's compiler writes it (`shader_compiler.cpp:1319-1371`): the direction goes through `vec3_to_oct_with_border`, and `texture` becomes `textureLod` at level 0, or at the bias when the call gives one. Behind the scene it reads layer 0 of the sky's last radiance. In the octmap pass it reads black (`sky.cpp:533`). A consumer of the package binds the radiance, a layer array, with `bindRadiance`, and the read takes its layer 0. Godot's layer holds the brightness of its bake, and the package's layer holds energy 1, so a colour read multiplies by `writeSkyBindings`'s `radianceEnergy`, 1 when none is given. The previewer writes the energy its layer 0 was baked at.",
      tsl: "a `textureLod` of the template's `radiance` texture",
    },
    {
      heading: '`AT_CUBEMAP_PASS`',
      rows: (row) => row.id === 'sky.global.AT_CUBEMAP_PASS',
      what: '`AT_CUBEMAP_PASS` is true while Godot draws the sky into the radiance octmap that reflections read, and false behind the scene (`sky.glsl:119-123`). `transpileSky` with the `octmap` pass gives that variant.',
      tsl: 'the defines of the template variant',
    },
    {
      heading: 'Render modes',
      rows: (row) => row.id === 'sky render_mode disable_fog' || row.id === 'sky render_mode use_debanding',
      what: "`disable_fog` defines `DISABLE_FOG`, which skips the scene's fog and `FOG` (`sky.glsl:279-301`). `use_debanding` defines `USE_DEBANDING`, which adds Godot's interleaved gradient noise of the pixel's window coordinate to the colour (`sky.glsl:313-314`).",
      tsl: 'the defines of the template variant',
    },
  ],
};

const PARTICLES_CHAPTER = {
  file: 'particles.md',
  title: 'Particles shaders',
  intro:
    "A shader of `shader_type particles` steps the particles of a GPUParticles3D. Godot links its `start()` and `process()` into its particles template, `particles.glsl`, a compute shader that runs once for each particle in each step (`particles_storage.cpp:822-1180`). The transpiler links the shader the same way. WebGL 2 has no compute shader, so each step draws one point pass into a row texture once for each texel of a particle's data, and each draw writes that texel of every particle. One program serves every draw, as one compute shader serves Godot's dispatch. `transpileParticles` gives the pass, and `ParticleProcess` holds the particles in two row textures in turn: `new ParticleProcess(particles, amount, sections, inputs)` takes what a settle holds still, `step(renderer, frames, push)` runs one step with the words of each section's `FrameParams`, newest first, which `particles.frameWords(frame)` encodes, and Godot's push constants. `read(renderer)` gives the words of every particle as Godot's `particles.data` holds them, in one kept buffer that the next read writes over. A GPUParticles3D whose process material steps no particle steps Godot's default particles shader (`particles_storage.cpp:1180-1183`).\n\nA parent's `emit_subparticle` appends to its sub-emitter's buffer, and answers false once the buffer is full, as Godot's `atomicAdd` against `particle_max` does (ADR-0107). Attractors and colliders fill `FrameParams` and bind their textures, so `COLLIDED` and `ATTRACTOR_FORCE` follow Godot's. A trail steps its heads, then the sections that replay them (`particles_storage.cpp:1202-1212`).",
  sections: [
    {
      heading: '`start()` and `process()`',
      rows: (row) =>
        /^particles\.(start|process)\.(COLOR|VELOCITY|MASS|ACTIVE|CUSTOM|TRANSFORM|USERDATA\d)$/.test(row.id),
      what: "Each of these reads and writes the particle's own data in Godot's `ParticleData` (`particles.glsl:98-117`). `start()` runs in the step a particle restarts in, and `process()` in each step it is active, after the template moves it by its velocity. A `USERDATAn` the shader reads adds a vec4 to each particle, as Godot's `USERDATAn_USED` define does.",
      tsl: "the particle's element of the template's `particles` buffer, held in a local from the step's first read, then written as the texel of the draw",
    },
    {
      heading: 'The step and the emitter',
      rows: (row) =>
        /^particles\.(start|process)\.(LIFETIME|DELTA|NUMBER|INDEX|EMISSION_TRANSFORM|EMITTER_VELOCITY|INTERPOLATE_TO_END|RANDOM_SEED|AMOUNT_RATIO|RESTART|RESTART_\w+)$/.test(
          row.id
        ) || /^particles\.global\.TIME$/.test(row.id),
      what: "These read the step's `FrameParams` and push constants, which the host writes before each step as Godot's `_particles_process` writes them. `TIME` is the shader time of the frame that runs the step: every step of one frame's preprocess reads the same `TIME` (`particles_storage.cpp:847`).",
      tsl: "the template's `frame_history` buffer and `params` uniforms",
    },
    {
      heading: '`PI`, `TAU` and `E`',
      rows: (row) => /^particles\.constants\./.test(row.id),
      what: 'Godot writes each constant into the shader as the text of `String::num` of its C++ value. The transpiler reads the same text as a float.',
      tsl: 'a float constant',
    },
    {
      heading: 'Sub-emitters, attractors and colliders',
      rows: (row) =>
        /^particles\.(start|process)\.(emit_subparticle|FLAG_EMIT_\w+)/.test(row.id) ||
        /^particles\.process\.(COLLIDED|COLLISION_NORMAL|COLLISION_DEPTH|ATTRACTOR_FORCE)$/.test(row.id),
      what: "`emit_subparticle` returns false when the system has no sub-emitter, because Godot's push constant `can_emit` is false (`particles_storage.cpp:1130-1155`). The transpiler holds `can_emit` and `sub_emitter_mode` false, and drops the branches they guard, which hold the template's atomics. The `FLAG_EMIT_*` constants are the flags Godot defines. With no collider and no attractor, `COLLIDED` is false, `COLLISION_NORMAL` and `ATTRACTOR_FORCE` are zero, and `COLLISION_DEPTH` is 0.",
      tsl: 'the template code with the sub-emitter push constants held false',
    },
    {
      heading: 'Render modes',
      rows: (row) => /^particles render_mode /.test(row.id),
      what: "`disable_velocity` defines `DISABLE_VELOCITY`, which stops the template from moving a particle by its velocity (`particles.glsl:335-340`). `collision_use_scale` defines `USE_COLLISION_SCALE`, which scales a particle's collision size, so it changes nothing with no collider. `disable_force` and `keep_data` define `DISABLE_FORCE` and `ENABLE_KEEP_DATA`, which Godot 4.6.3's template does not read (`particles_storage.cpp:111-114`).",
      tsl: 'the defines of the template',
    },
  ],
};

const FOG_CHAPTER = {
  file: 'fog.md',
  title: 'Fog shaders',
  intro:
    "A shader of `shader_type fog` fills a FogVolume. Godot links its `fog()` into its volume template, `volumetric_fog.glsl`, a compute shader that runs once for each froxel of the box the volume covers and adds the volume's density, scattering and emission into three `r32ui` maps with image atomics (`fog.cpp:696-786`). The transpiler links the shader the same way. WebGL 2 has no compute shader and no image atomic, so the pass is a fragment pass over a 2D atlas of the grid's layers: the three maps are the lanes of one `RGBA32UI` texel, and the fragment at a texel runs the invocation whose own texel it is, reading the maps as they stand before the volume. `transpileFog` gives the pass, and `FogDensityMaps` runs one draw per FogVolume. A FogVolume with no FogMaterial and no valid fog shader runs Godot's default fog shader, and a FogMaterial runs the shader `FogMaterial` generates (`fog_material.cpp:146`).",
  sections: [
    {
      heading: 'What a volume adds',
      rows: (row) => /^fog\.fog\.(DENSITY|ALBEDO|EMISSION)$/.test(row.id),
      what: 'The template adds `DENSITY` in 1024ths, and `ALBEDO` and `EMISSION` times the density clamped to 0..1, each packed 11-11-10 into its map. A channel the add overflows saturates (`volumetric_fog.glsl:240-300`). A density at or under 0.001 adds nothing.',
      tsl: "the held lanes of the froxel's texel, updated as the template's atomics update the maps",
    },
    {
      heading: 'Where the froxel lies',
      rows: (row) =>
        /^fog\.fog\.(WORLD_POSITION|OBJECT_POSITION|UVW|SIZE|SDF)$/.test(row.id) ||
        /^fog\.global\.TIME$/.test(row.id),
      what: "These read the froxel's centre in world space, jittered as the frame's temporal reprojection jitters it, and the volume's push constants: its position, size and shape. `UVW` is the froxel's place in the volume's box, or in the view's grid for a WORLD volume. `SDF` is the signed distance to the shape. `TIME` is the shader time of the frame.",
      tsl: "the template's `scene_params` and `params` uniforms",
    },
    {
      heading: '`PI`, `TAU` and `E`',
      rows: (row) => /^fog\.constants\./.test(row.id),
      what: 'Godot writes each constant into the shader as the text of `String::num` of its C++ value. The transpiler reads the same text as a float.',
      tsl: 'a float constant',
    },
  ],
};

const SPATIAL_CHAPTER = {
  file: 'spatial.md',
  title: 'Spatial shaders',
  intro:
    "A shader of `shader_type spatial` draws a mesh of a 3D view. Godot links it into its scene template, `forward_clustered/scene_forward_clustered.glsl`: `vertex()` and `fragment()` fill the template's code slots, each built-in reads as the template's GLSL for it, and each name of the shader takes Godot's `m_` id. The transpiler links the shader the same way and transpiles both stages of the template's colour pass to TSL. `transpileSpatial` gives the material. `withGodotAttributes` writes a geometry's position, normal and tangent as Godot's mesh storage writes an uncompressed surface. `writeSpatialBindings` writes the template's scene data from the camera, and `SCENE_BINDINGS` names the line of Godot's C++ behind each value. The material writes each object's transform as Godot's instance data just before it draws the object. In the previewer, a ShaderMaterial with a spatial shader draws on each surface of an unskinned mesh: a MeshInstance3D's mesh, `surface_material_override` and `material_override`. A shader on any other draw, such as a skinned mesh, a MultiMesh or a `next_pass`, draws Godot's default 3D surface, and the previewer logs a warning that names the draw.",
  sections: [
    {
      heading: 'Render mode `unshaded`',
      rows: (row) => row.id === 'spatial render_mode unshaded',
      what: '`unshaded` defines `MODE_UNSHADED`, so the template writes `ALBEDO` and `ALPHA` to the frame with no light or ambient light (`scene_forward_clustered.glsl:2978-2981`). The fog still mixes in after it (`scene_forward_clustered.glsl:2987-2989`).',
      tsl: 'the defines of the template variant',
    },
    {
      heading: 'Cull modes',
      rows: (row) => /^spatial render_mode cull_/.test(row.id),
      what: '`cull_back`, the default, culls the faces seen from behind, `cull_front` the faces seen from the front, and `cull_disabled` none. Godot turns the cull round for a mesh of a negative scale (`render_forward_clustered.cpp:411`). three turns the winding of the mesh round instead, which turns `gl_FrontFacing` round too, so the transpiler turns `FRONT_FACING` back for a mirrored mesh and reads as Godot does. `cull_front` and `cull_disabled` define `DO_SIDE_CHECK`, so the template turns `NORMAL` round on a face seen from behind (`scene_forward_clustered.glsl:1263`).',
      tsl: "the material's `side`, and the defines of the template variant",
    },
    {
      heading: 'Render mode `wireframe`',
      rows: (row) => row.id === 'spatial render_mode wireframe',
      what: '`wireframe` draws each triangle as its three edges (`scene_shader_forward_clustered.cpp:425`). The cull runs on the triangle first, so `cull_back` keeps the edges of the front faces only, and `FRONT_FACING` and `NORMAL` follow the face of the triangle. The depth prepass draws the edges too. The Compatibility renderer of a game draws the triangles filled, as it builds the line index only for the editor (`mesh_storage.cpp:289`). A shader that writes `POINT_SIZE` or reads `POINT_COORD` draws points, which the mode leaves as they are. Firefox has no `WEBGL_polygon_mode`, so there the edges of the faces seen from behind stay and `FRONT_FACING` is always true.',
      tsl: "`WEBGL_polygon_mode` around the material's draw, and three's `wireframe` without it",
    },
    {
      heading: 'Depth modes',
      rows: (row) => /^spatial render_mode depth_(draw|test)_/.test(row.id),
      what: '`depth_test_disabled` draws with no depth test, and `depth_test_inverted` draws only the fragments behind the depth already drawn (`scene_shader_forward_clustered.cpp:352-360`). `depth_draw_never` writes no depth. `depth_draw_opaque`, the default, writes depth in the opaque pass only, and `depth_draw_always` in the alpha pass too. A shader with `depth_draw_never` or with a depth test other than the default draws in the alpha pass (`scene_shader_forward_clustered.h:279`), after the opaque objects, the farthest object first.',
      tsl: "the material's `depthTest`, `depthFunc`, `depthWrite` and `transparent`",
    },
    {
      heading: 'Blend modes',
      rows: (row) => /^spatial render_mode blend_/.test(row.id),
      what: "`blend_mix`, the default, draws in the opaque pass with no blend. It draws in the alpha pass when the shader names `ALPHA` with no alpha cut, or with a cut and `ALPHA_ANTIALIASING_EDGE` or `ALPHA_TEXTURE_COORDINATE`. It also does when the shader reads a screen, depth or normal roughness texture, or has `depth_draw_never`, `depth_test_disabled` or `depth_test_inverted` (`scene_shader_forward_clustered.h:279-287`). `blend_add`, `blend_sub`, `blend_mul` and `blend_premul_alpha` draw in the alpha pass and blend with Godot's factors for the mode (`material_storage.cpp:651-716`), the colour and the alpha each with its own.",
      tsl: "the material's `blending` and its blend factors, and `transparent`",
    },
    {
      heading: 'Alpha to coverage modes',
      rows: (row) => /^spatial render_mode alpha_to_coverage/.test(row.id),
      what: "`alpha_to_coverage` and `alpha_to_coverage_and_one` replace the blend mode with Godot's alpha to coverage blend (`scene_shader_forward_clustered.cpp:239-241`), so a shader that names no `ALPHA` stays in the opaque pass whatever its blend mode. In the alpha pass Godot turns on alpha to coverage, and `alpha_to_coverage_and_one` alpha to one too (`scene_shader_forward_clustered.cpp:431-437`). WebGL skips alpha to coverage on a target of one sample (GLES 3.0.6 §4.1.3), which Godot's default `msaa_3d` draws into. There the transpiler discards a fragment of alpha below 0.5 and `alpha_to_coverage_and_one` sets the alpha of the rest to 1. Vulkan leaves the coverage mask to the driver. On one sample lavapipe covers a 2 by 2 ordered dither by the alpha, so on an alpha ramp the transpiler covers other pixels than Godot does on lavapipe, in about the same share. Another driver can cut at a threshold or dither in another pattern. On a target of 4 samples WebGL turns alpha to coverage on, and a mask of alpha 0 or 1 matches Godot. On 2 samples the browser's GL places the samples elsewhere than lavapipe does, so every edge covers other samples: an opaque quad's edges differ by 67 pixels over 2/255 in a 64 by 64 scene. 4 samples place them alike. WebGL has no alpha to one, so there the stored alpha stays the shader's: the blend takes the colour at weight 1, and an opaque viewport drops the alpha.",
      tsl: "the material's `alphaToCoverage` and blend factors, and a `Discard` behind a uniform that reads the target's samples",
    },
    {
      heading: 'The space of `VERTEX` in `vertex()`',
      rows: (row) =>
        ['skip_vertex_transform', 'world_vertex_coords', 'ensure_correct_normals']
          .map((mode) => `spatial render_mode ${mode}`)
          .includes(row.id),
      what: "`skip_vertex_transform` leaves `VERTEX`, `NORMAL`, `TANGENT` and `BINORMAL` as `vertex()` writes them, so `vertex()` turns them to view space itself. `world_vertex_coords` hands `vertex()` the vertex and its normals in world space, and the template turns them to view space after it. `ensure_correct_normals` defines `ENSURE_CORRECT_NORMALS`, which no line of Godot 4.6.3's scene template reads.",
      tsl: 'the defines of the template variant',
    },
    {
      heading: '`ALBEDO`, `ROUGHNESS` and `METALLIC`',
      rows: (row) =>
        [
          'spatial.vertex.ROUGHNESS',
          'spatial.fragment.ALBEDO',
          'spatial.fragment.ROUGHNESS',
          'spatial.fragment.METALLIC',
        ].includes(row.id),
      what: "`ALBEDO` is the surface colour `fragment()` writes, linear. `ROUGHNESS` and `METALLIC` are the surface's roughness and metalness, which an unshaded surface reads in no colour. Godot's template holds each in a local of `fragment_shader`, or of `vertex_shader` for the vertex stage's `ROUGHNESS`.",
      tsl: "the template's locals `albedo`, `roughness` and `metallic`",
    },
    {
      heading: '`NORMAL`, `TANGENT`, `BINORMAL`, `UV`, `UV2` and `COLOR`',
      rows: (row) =>
        ['NORMAL', 'TANGENT', 'BINORMAL', 'UV', 'UV2', 'COLOR']
          .map((name) => `spatial.fragment.${name}`)
          .includes(row.id),
      what: "The mesh's attributes as `fragment()` reads them, interpolated: the normal, tangent and binormal in view space, the two UV sets and the vertex colour. `withGodotAttributes` stores them as Godot stores an uncompressed surface: the normal and tangent as 16-bit octahedrons, the colour as four bytes. With no tangent array, Godot makes a tangent up from the normal, and so does the transpiler.",
      tsl: "the template's varyings `normal_interp`, `tangent_interp`, `binormal_interp`, `uv_interp`, `uv2_interp` and `color_interp`",
    },
    {
      heading: '`NORMAL`, `TANGENT`, `BINORMAL`, `UV` and `UV2` in `vertex()`',
      rows: (row) =>
        ['NORMAL', 'TANGENT', 'BINORMAL', 'UV', 'UV2']
          .map((name) => `spatial.vertex.${name}`)
          .includes(row.id),
      what: "The mesh's attributes as `vertex()` reads and writes them, for one vertex: the normal, tangent and binormal in model space, and the two UV sets. Godot's template holds each in a local of `vertex_shader`, which it turns to view space and writes to its varying after `vertex()` returns.",
      tsl: "the template's locals `normal`, `tangent`, `binormal`, `uv_interp` and `uv2_interp` of the vertex stage",
    },
    {
      heading: 'The vertex and its ids in `vertex()`',
      rows: (row) =>
        ['VERTEX', 'POSITION', 'COLOR', 'VERTEX_ID', 'INSTANCE_ID', 'INSTANCE_CUSTOM']
          .map((name) => `spatial.vertex.${name}`)
          .includes(row.id),
      what: "`VERTEX` is the vertex in model space, which the template turns to view space after `vertex()` returns. A write to `POSITION` replaces the template's clip position. `COLOR` is the vertex colour that `fragment()` reads. `VERTEX_ID` is the vertex's index in its own surface, which Godot draws from its own vertex array, and `INSTANCE_ID` is GL's instance index. A mesh outside a MultiMesh has an `INSTANCE_CUSTOM` of zero.",
      tsl: "the template's locals `vertex`, `position`, `color_interp` and `instance_custom`, the attribute `vertex_id_attrib` that `withGodotAttributes` writes, and an instance index of 0. A geometry that merges several surfaces names the first vertex of each with `withSurfaceStarts(geometry, starts)` before `withGodotAttributes`, so `VERTEX_ID` counts from 0 in each surface. With no starts, it counts every vertex of the geometry",
    },
    {
      heading: 'Custom arrays, bones and `Z_CLIP_SCALE` in `vertex()`',
      rows: (row) =>
        ['CUSTOM0', 'CUSTOM1', 'CUSTOM2', 'CUSTOM3', 'BONE_INDICES', 'BONE_WEIGHTS', 'Z_CLIP_SCALE']
          .map((name) => `spatial.vertex.${name}`)
          .includes(row.id),
      what: "`CUSTOM0` to `CUSTOM3` are a mesh's custom arrays, each a `vec4` with the missing lanes read as 0 and the last as 1. `BONE_INDICES` and `BONE_WEIGHTS` are the four bones of a vertex and their weights, read with no skeleton as the arrays hold them. `withGodotAttributes` reads the custom arrays from the attributes `custom0` to `custom3`, and the bones from `godotBoneIndices` and `godotBoneWeights`, or from three's `skinIndex` and `skinWeight` when the geometry has neither. On an ArrayMesh with eight weights for each vertex, both read `skin_data` with the 16-byte stride Godot binds, so a vertex reads part of another vertex's record, as in Godot. A write to `Z_CLIP_SCALE` pulls the depth towards the camera: the template mixes the clip position's z with its w.",
      tsl: "the attributes `custom0_attrib` to `custom3_attrib`, `bone_attrib` as 16-bit integers and `weight_attrib`, and the template's local `z_clip_scale`",
    },
    {
      heading: 'Matrices',
      rows: (row) =>
        /^spatial\.(vertex|fragment)\.(MODEL_MATRIX|MODEL_NORMAL_MATRIX|VIEW_MATRIX|INV_VIEW_MATRIX|PROJECTION_MATRIX|INV_PROJECTION_MATRIX|MODELVIEW_MATRIX|MODELVIEW_NORMAL_MATRIX|MAIN_CAM_INV_VIEW_MATRIX)$/.test(
          row.id
        ),
      what: "The object's, camera's and projection's matrices as both stages read them. The template reads the object's matrix from the instance data and the others from its scene data. The projection is Vulkan's: y flipped and depth reversed into 0 to 1. `MODELVIEW_MATRIX` and `MODELVIEW_NORMAL_MATRIX` are products the vertex stage works out.",
      tsl: "the template's uniforms `scene_data_block.data.*` and its instance rows",
    },
    {
      heading: 'Positions, layers and the viewport',
      rows: (row) =>
        /^spatial\.(vertex|fragment)\.(NODE_POSITION_WORLD|CAMERA_POSITION_WORLD|CAMERA_DIRECTION_WORLD|NODE_POSITION_VIEW|CAMERA_VISIBLE_LAYERS|VIEWPORT_SIZE)$/.test(
          row.id
        ),
      what: "The object's origin in world and view space, the camera's position and backward axis in world space, the camera's 20 visual layers as bits, and the viewport's size in pixels. Godot's template reads each from a column of a matrix or a field of its scene data.",
      tsl: "the template's text for each built-in, read from its uniforms",
    },
    {
      heading: 'Views',
      rows: (row) =>
        /^spatial\.(vertex|fragment)\.(VIEW_INDEX|VIEW_MONO_LEFT|VIEW_RIGHT|EYE_OFFSET)$/.test(row.id),
      what: 'A view with one eye has a `VIEW_INDEX` of 0 and an `EYE_OFFSET` of zero. `VIEW_MONO_LEFT` is 0 and `VIEW_RIGHT` is 1.',
      tsl: "the template's text with no multiview define",
    },
    {
      heading: '`ALPHA` and `PREMUL_ALPHA_FACTOR`',
      rows: (row) => ['spatial.fragment.ALPHA', 'spatial.fragment.PREMUL_ALPHA_FACTOR'].includes(row.id),
      what: "`ALPHA` is the surface's opacity, which the template writes as the alpha of the frame's colour. A shader that names `ALPHA` draws in the alpha pass and blends with its blend mode, unless it also names `ALPHA_SCISSOR_THRESHOLD` or `ALPHA_HASH_SCALE` with no `ALPHA_ANTIALIASING_EDGE` (`scene_shader_forward_clustered.h:279-287`). Under `blend_premul_alpha`, `PREMUL_ALPHA_FACTOR` scales the colour before the blend (`scene_forward_clustered.glsl:2991-2993`).",
      tsl: "the template's locals `alpha` and `premul_alpha`, and the material's `transparent`",
    },
    {
      heading: 'The alpha cut',
      rows: (row) =>
        ['ALPHA_SCISSOR_THRESHOLD', 'ALPHA_HASH_SCALE', 'ALPHA_ANTIALIASING_EDGE', 'ALPHA_TEXTURE_COORDINATE']
          .map((name) => `spatial.fragment.${name}`)
          .includes(row.id),
      what: '`ALPHA_SCISSOR_THRESHOLD` discards a fragment whose alpha is below it. `ALPHA_HASH_SCALE` discards a fragment whose alpha is below a hash of its position in the object, at that scale. Either sets the alpha of the rest to 1 (`scene_forward_clustered.glsl:1383-1416`). `ALPHA_ANTIALIASING_EDGE` keeps the alpha instead and ramps it across one pixel at the edge, past the scissor threshold, with `ALPHA_TEXTURE_COORDINATE` for the mip level (`scene_forward_aa_inc.glsl:45-56`).',
      tsl: "the template's alpha cut and `compute_alpha_antialiasing_edge`",
    },
    {
      heading: 'The depth prepass and `depth_prepass_alpha`',
      rows: (row) => row.id === 'spatial render_mode depth_prepass_alpha',
      what: "Godot's Forward+ draws a depth prepass before the opaque colour pass, which then tests EQUAL and writes no depth (`render_forward_clustered.cpp:2081-2112`, `scene_shader_forward_clustered.cpp:448-453`). The prepass draws each opaque surface, and each alpha surface with `depth_prepass_alpha` or alpha antialiasing (`scene_shader_forward_clustered.h:288-293`). A surface is shared unless it writes `VERTEX`, `POSITION`, `MODELVIEW_MATRIX`, `PROJECTION_MATRIX` or `Z_CLIP_SCALE`, or uses `discard`, an alpha cut, alpha antialiasing, point size or a stencil reference. Render modes `depth_prepass_alpha`, `particle_trails`, `world_vertex_coords`, `wireframe` and a cull mode other than `cull_back` also give a surface its own depth draw (`scene_shader_forward_clustered.h:295-298`). The prepass draws a shared surface with Godot's default material, and any other surface with its own program. In the prepass `opaque_prepass_threshold` is 0.99, so `depth_prepass_alpha` writes depth only where `ALPHA` reaches 0.99 (`scene_forward_clustered.glsl:1427-1431`). On gl_compatibility the prepass draws every surface with its own program, cut at 0.99, and the colour pass tests the prepass depth with LEQUAL (`rasterizer_scene_gles3.cpp:2635, 3124-3143, 3536-3540`). It takes an alpha surface only with `depth_prepass_alpha`, and draws nothing on a GPU of a vendor in `rendering/driver/depth_prepass/disable_for_vendors` (`config.cpp:194-207`). Mobile draws no depth prepass.",
      tsl: "`createDepthPrepass`, whose first object draws the prepass with the surface's vertex stage or its own program and no colour",
    },
    {
      heading: 'Stencil modes of `spatial`',
      rows: (row) => row.id.startsWith('spatial stencil_mode '),
      what: "A `spatial` shader with a stencil reference tests the stencil in its colour pass, never in the depth prepass or a shadow pass (`scene_shader_forward_clustered.cpp:362`). With no reference the stencil modes do nothing (`:208`). The test compares the reference with the stored value by the compare mode, `compare_always` when the shader names none. `read` compares the whole stored value. Without `read` the compare sees 0 on both sides, so `compare_equal` passes everywhere and `compare_less` nowhere. `write` stores the reference where the depth test passes, and `write_depth_fail` where it fails. A value that fails the stencil test stays (`:375-401`). Godot puts a stencil read in the alpha pass. A shader that reads the stencil in the opaque pass still draws, and Godot prints an error that `TranspiledSpatial.printedErrors` holds (`render_forward_clustered.cpp:4099-4108`). An opaque surface with a stencil reference turns on the depth prepass on Forward+ and gl_compatibility, also where the project turns it off, so it writes only where it is the nearest opaque surface (`render_forward_clustered.cpp:1166, 2080`, `rasterizer_scene_gles3.cpp:2602`). Mobile draws such a surface after the other opaque surfaces instead (`render_forward_mobile.h:347-356`). The target needs a stencil buffer, which three's `WebGLRenderTarget` has with `stencilBuffer: true`. Without one every stencil test passes.",
      tsl: "the material's `stencilWrite`, `stencilFunc`, `stencilRef`, masks and stencil operations",
    },
    {
      heading: '`DEPTH`',
      rows: (row) => row.id === 'spatial.fragment.DEPTH',
      what: "`DEPTH` is the fragment's depth, which starts at `FRAGCOORD.z`: Godot's depth, 1 at the near plane and 0 at the far plane (`scene_shader_forward_clustered.cpp:770`). The depth prepass draws a shared surface with Godot's default material, which writes the rasterised depth, and the opaque colour pass tests EQUAL against it. So an opaque shared shader shows only where `DEPTH` equals the rasterised depth. A shader with its own depth draw writes its own `DEPTH` in the prepass. The section on the depth prepass names the shared surfaces. On gl_compatibility every shader has its own depth draw.",
      tsl: "`gl_FragDepth` as 1 minus `DEPTH`, since GL's depth is not reversed",
    },
    {
      heading: '`FOG` and `fog_disabled`',
      rows: (row) => ['spatial.fragment.FOG', 'spatial render_mode fog_disabled'].includes(row.id),
      what: "`FOG` is the fog's colour and amount, which starts at `(0, 0, 0, 1)` (`scene_forward_clustered.glsl:1240`). A shader that writes `FOG` replaces the environment's fog with it. A shader that leaves `FOG` alone gets the environment's fog: the exponential or depth fog, and the height fog (`scene_forward_clustered.glsl:1102-1162`). The aerial perspective and the sun scatter read the sky's radiance and the directional lights, which the lit template binds (#1453). The template premultiplies the colour by the amount and keeps 1 minus the amount (`scene_forward_clustered.glsl:1524-1525`), packs both into half floats, and gives out `colour × (1 − FOG.a) + FOG.rgb × FOG.a` (`scene_forward_clustered.glsl:2987-2989`). So a write of `FOG.rgb` alone covers the surface with that colour. A premultiplied alpha scales the colour after the fog (`scene_forward_clustered.glsl:2991-2993`). `fog_disabled` leaves out the fog and the shader's `FOG` (`scene_forward_clustered.glsl:1486, 2987`). Godot's Mobile and gl_compatibility start `FOG` at `(0, 0, 0, 0)` and mix the colour in without the premultiply (`scene_forward_mobile.glsl:1158, 2273`, `drivers/gles3/shaders/scene.glsl:2029, 2553`). The package draws a gl_compatibility project through the GLES3 scene shader, and a Mobile project with Forward+'s colour output (#2035).",
      tsl: "the template's fog code with `CUSTOM_FOG_USED` or `FOG_DISABLED` defined",
    },
    {
      heading: '`POINT_SIZE` and `POINT_COORD`',
      rows: (row) => ['spatial.vertex.POINT_SIZE', 'spatial.fragment.POINT_COORD'].includes(row.id),
      what: "A shader that names `POINT_SIZE` or `POINT_COORD` draws its surface as points, whatever the mesh's primitive (`scene_shader_forward_clustered.cpp:417-418`). Each vertex is a point, so a triangle list draws each corner. `POINT_SIZE` is the point's size in pixels, 1 when the shader leaves it alone (`scene_forward_clustered.glsl:446`). `POINT_COORD` runs from 0 to 1 across the point, with y down, and is `(0.5, 0.5)` when the shader names no `POINT_SIZE` (`:1337-1347`). three's node shaders write a size of 1 to every point, so the package takes Godot's draw for a device with no point size (`:707-725`): each vertex is an instance of six vertices, which the template moves to the corners of a square of `POINT_SIZE` pixels. Draw such a surface with `emulatedPointGeometry(geometry)` when `TranspiledSpatial.pointDraw` is `emulated`, and as `THREE.Points` when it is `native`. Points ignore the cull mode, and `FRONT_FACING` is true. Vulkan draws a size below 1 as 1 pixel, while Godot's square for it is smaller, or empty at 0 or below. A surface of lines draws each line from its first vertex, so `withGodotAttributes(geometry, 'lines')` turns each line for a `flat` varying. Chromium draws a line with ANGLE's Bresenham rule, which differs from Vulkan's on some pixels of each line.",
      tsl: "the template's emulated point size with `sc_emulate_point_size` true, `gl_InstanceIndex` as three's `instanceIndex`, and three's `pointUV` turned for `gl_PointCoord`",
    },
    {
      heading: '`RADIANCE` and `IRRADIANCE`',
      rows: (row) => ['spatial.fragment.RADIANCE', 'spatial.fragment.IRRADIANCE'].includes(row.id),
      what: "`RADIANCE` and `IRRADIANCE` are colours a shader writes, which start at `(0, 0, 0, 0)` (`scene_forward_clustered.glsl:1241-1246`). The lit template mixes the sky's reflection towards `RADIANCE.rgb` by `RADIANCE.a`, and the ambient light towards `IRRADIANCE.rgb` by `IRRADIANCE.a` (`scene_forward_clustered.glsl:1735-1737, 1760-1762`). An unshaded surface reads neither, so on it a write changes nothing. A lit surface reads them once it has the sky's light (#1453).",
      tsl: "the template's `custom_radiance` and `custom_irradiance`",
    },
    {
      heading: 'Outputs only the light reads, in `fragment()`',
      rows: rowsWithIds(LIT_OUTPUT_BUILT_INS.map((name) => `spatial.fragment.${name}`)),
      what: "Each of these outputs starts at Godot's default: `SPECULAR` 0.5, `AO` 1, `NORMAL_MAP` and `BENT_NORMAL_MAP` `(0.5, 0.5, 0.5)`, `NORMAL_MAP_DEPTH` 1, `ANISOTROPY_FLOW` `(1, 0)`, `SSS_TRANSMITTANCE_COLOR` `(0, 0, 0, 1)` and the others 0 (`scene_forward_clustered.glsl:1225-1297`). A shader reads the value it wrote. The unshaded template draws `ALBEDO` and `ALPHA` only (`scene_forward_clustered.glsl:2980`), so on an unshaded surface a write changes nothing that draws. `NORMAL_MAP`, `BENT_NORMAL_MAP` and `ANISOTROPY` still run the template's normal and tangent code after `fragment()`, which reads `TANGENT` and `BINORMAL`. A lit surface reads each of them in its light function, as the next sections say.",
      tsl: "the template's locals, and its normal map and anisotropy code",
    },
    {
      heading: 'A lit surface under directional lights',
      rows: (row) =>
        /^spatial render_mode (diffuse|specular)_/.test(row.id) ||
        ['ambient_light_disabled', 'shadows_disabled', 'debug_shadow_splits'].includes(
          row.id.replace('spatial render_mode ', '')
        ),
      what: "A spatial shader without `render_mode unshaded` is lit. The template runs Godot's light function, `light_compute`, once for each DirectionalLight3D that lights surfaces, and adds the ambient light (`scene_forward_clustered.glsl:2278-2648`, `scene_forward_lights_inc.glsl:62-277`).\n\n`writeSpatialBindings` takes the lights as `directionalLights`, each a `DirectionalLight` in Godot's terms. A `DirectionalLight` holds the direction away from where it shines, the signed energy, the linear colour and `light_specular`. It also holds the angular distance as `1 - cos(angle)`, `light_cull_mask`, the bake mode and the fog energy. `writeSpatialBindings` fills Godot's light buffer from them as `light_storage.cpp:630-692` does: the direction in view space, the energy times PI, at most 8 lights. A Sky Only light lights no surface, so the caller leaves it out.\n\n`ambientLight` is the flat ambient light before the sky's share mixes in, the clear colour with no Environment, and `ambient_light_disabled` drops it. `sky` is the Environment's sky as a `SceneSky`. It holds Godot's radiance octmap array, the energy each layer was baked at, and the array's pixel and border sizes. It also holds the world to sky basis, `background_energy_multiplier`, the sky's share of the ambient light, and whether surfaces reflect it.\n\n`bakeSkyRadiance(renderer, octmapSky, options)` bakes the array from the sky's octmap pass, `transpileSky(text, { pass: 'octmap' })`, as `sky.cpp:1273-1356` does. Its `radiance` holds the layers, their energies and the two sizes, which a `SceneSky` spreads in. `options` takes the Sky's `radiance_size` and `process_mode`, the lights and the `TIME` the sky reads, and `background_energy_multiplier` as `energy`. The bake owns the octmap pass, and `dispose()` frees both.\n\nThe bake serves Forward+ and Mobile. A gl_compatibility project's `radianceCube` has no package bake yet (#2269). The template reads the sky's ambient light, reflection and clear coat reflection from `sky`, and the fog's aerial perspective (`scene_forward_clustered.glsl:1102-1122`, `:1695-1795`), as `render_scene_data_rd.cpp:163-246` sets them.\n\n`emissiveExposure` is the camera attributes' exposure factor, which scales `EMISSION`. `roughnessLimiter` is the project's `rendering/anti_aliasing/screen_space_roughness_limiter` settings, Godot's defaults when left out. The opaque pass applies the limiter while it is enabled, and the alpha pass never does (`render_scene_data_rd.cpp:258-262`).\n\nThe diffuse modes `diffuse_burley`, `diffuse_lambert`, `diffuse_lambert_wrap` and `diffuse_toon`, and the specular modes `specular_schlick_ggx`, `specular_toon` and `specular_disabled`, pick the template's branch of the light function. Godot's DFG table, which the specular reads, is one texture that every program shares. A sun's shadow reads `directionalShadowAtlas`, and `shadows_disabled` leaves the shadows out. `debug_shadow_splits` tints the shadow of each split red, green, blue and yellow, from near to far (`scene_forward_clustered.glsl:2602-2614`).\n\n`positionalLights` holds the OmniLight3Ds and SpotLight3Ds, each a `PositionalLight`. A `PositionalLight` holds the world transform, the signed energy, the linear colour, the range and the distance attenuation. It holds the spot angle in degrees and its attenuation, `light_size`, `light_specular`, `light_cull_mask`, the bake mode and the fog energy. It also holds a `shadow` and a `projectorRect` when the light has them. The template fills Godot's omni and spot buffers from them as `light_storage.cpp:760-1040` does, nearest to the camera first.\n\nA light's `shadow` can hold `qualityRadius`, the `radius` of the project's `positional_shadow/soft_shadow_filter_quality` row. `quality.directionalShadows` and `quality.positionalShadows` can hold the rows of the two `soft_shadow_filter_quality` settings. Each field that is left out takes Soft Low, Godot's default. Each row holds the `RS::ShadowQuality` as `level`, and the tap counts and radius of `renderer_scene_render_rd.cpp:1147-1223`. `SHADOW_QUALITIES` holds the six rows by `ShadowQualityLevel`, and `GODOT_SHADER_QUALITY` holds Godot's default `quality`, which a caller spreads to change one field. `writeSpatialBindings` writes the kernels of both rows and `specialiseSpatial` keys their tap counts, so a caller gives both calls the same `quality`. `declareSunShadow` and `declarePositionalShadow` take the same row as `quality`, and Soft Low when it is left out. `sizeDirectionalShadowAtlas(side)` gives the one directional atlas the project's `directional_shadow/size`, and rounds it up to a power of two as Godot's editor does. It throws a `RangeError` for a side under 1 or an infinite side, which three cannot draw into. The atlas is 4096 texels square until a caller sizes it.\n\nIn Forward+, supply scene counts to `specialiseSpatial` before you draw. Set `holdsAtMostOneSun` to true for zero or one directional light. Set both fields of `heldLights` to false only when the scene holds neither an omni light nor a spot light. Count hidden lights and lights in child scenes. Leave unknown bounds unset. Update the bounds before drawing an edited scene.\n\n`writeSpatialBindings` and the fog density pass take `fitsClusterMasks` on the scene. Set it to true only when the scene holds no area lights and at most 32 entries in each list. The four lists contain omni lights, spot lights, decals and reflection probes. Count hidden entries too. Use the same bound for every camera. The default keeps full lists. A `beforeEachDraw` callback can switch between the layouts without changing the program.\n\nEach fragment finds its lights through the element cluster (ADR-0108). `pairedLightsOf(lights, worldBox, layers)` pairs the lights with one instance, and `specialiseSpatial` takes the result as `pairedLights`. A paired light with a size or a projector turns on the soft shadow or the projector branch (`renderer_scene_cull.cpp:1785-1786`). A shadow reads `positionalShadowAtlas`, and a projector reads the decal atlas.\n\n`specialiseSpatial` takes `holdsDecals`, whether the scene holds a Decal, false when left out. Every render also states `holdsReflectionProbes`, whether the scene holds a visible ReflectionProbe. A program folds the loop of each that the scene does not hold. Godot's Mobile renderer folds each loop for an instance that pairs with none (`render_forward_mobile.cpp:2369-2370`). A program that `specialiseSpatial` has not specialised folds both. So a caller that binds `decals` with `writeSpatialBindings` also calls `specialiseSpatial` with `holdsDecals: true`, or the program draws no decal. A caller that binds `reflectionProbes` does the same with `holdsReflectionProbes: true`. A render without `holdsReflectionProbes` fails to type-check, and `specialiseSpatial` throws on it.\n\nA Forward+ or Mobile program that declares more samplers than `renderer.capabilities.maxTextures` builds again without scene features until it fits. It drops them in the order of ADR-0126, and the package logs nothing. A program that no drop fits keeps the features it had before the fit. three warns on each draw of it (r187 `WebGLTextures.js:572-586`), and it fails to link where one stage passes that stage's own limit.\n\nIn a gl_compatibility project the template is Godot's GLES3 `drivers/gles3/shaders/scene.glsl`. Its base pass lights the suns with no shadow and the first shadowed sun. Each later shadowed sun lights the surface in a pass of its own (`rasterizer_scene_gles3.cpp:3183-3525`). The material sums the passes' colour in one draw. A `blend_mul` surface cannot carry the sum, so it draws the later passes in a second draw that adds, as Godot does (ADR-0096). `followWithAddedPasses(mesh, spatial)` draws that second draw after each colour draw of the material on the mesh, and `disposeSpatial(spatial)` frees both materials and the row textures.\n\nIn a gl_compatibility project, the `sky` also holds Godot's GLES3 radiance cube as `radianceCube`. The base pass reads it for the ambient light and the reflection (`rasterizer_scene_gles3.cpp:3087-3090`, ADR-0097). `hasEnvironment` says whether an Environment draws the frame: with none, GLES3 lights no ambient light (`rasterizer_scene_gles3.cpp:1622`).\n\nIn a gl_compatibility project, an object takes at most 8 OmniLight3Ds and 8 SpotLight3Ds, the ones with the best score (`renderer_scene_cull.cpp:2959-3036`), and `writeSpatialBindings` picks them for each draw.\n\n`pairedObject` is the drawn object: its `box` is the world box of the whole instance, a light's `light_cull_mask` must meet its `layers`, and `lightsBefore` counts the `positionalLights` that come before it in the scene tree. With no `pairedObject`, the draw meets every light whose `light_cull_mask` holds layer 1, and takes 8 of them without a score. When more than 8 lights reach the object, `lightsBefore` and each light's optional `pairingRank`, its place in the order Godot pairs with an object before them all, settle which ones Godot takes. `lightEnergy` on a light is its `light_energy` with no exposure and no distance fade, which the score reads.\n\nIn such a project, `specialiseSpatial` takes `heldLights`, whether the scene holds an omni light and a spot light, and leaves the code of an absent type out of the program. An omni or spot light with a `shadow` lights with no shadow.",
      tsl: "the template's light loop and light function, `DIRECTIONAL_LIGHT_BINDINGS`, and Godot's DFG table as a half-float texture",
    },
    {
      heading: 'Lights at the vertices: `vertex_lighting`',
      rows: (row) => row.id === 'spatial render_mode vertex_lighting',
      what: "`vertex_lighting` defines `USE_VERTEX_LIGHTING` (`scene_shader_forward_clustered.cpp:883`). The vertex stage then lights each vertex with Godot's simplified light function, `light_compute_vertex`: Lambert or Lambert wrap diffuse and a normalised Blinn-Phong specular (`scene_forward_vertex_lights_inc.glsl:13-41`). The surface's `NORMAL` and `ROUGHNESS` there are the vertex stage's. The fragment adds the interpolated light, and the first sun's shadow scales its share of it (`scene_forward_clustered.glsl:2241-2244, 2494-2497`). A `light()` function does not run. The project setting `rendering/shading/overrides/force_vertex_shading` lights every surface this way. `transpileSpatial` takes it as `sceneShading.isVertexShadingForced`, false when left out.",
      tsl: "the template's vertex light loop and `scene_forward_vertex_lights_inc.glsl`",
    },
    {
      heading: 'Skin subsurface scattering: `sss_mode_skin`',
      rows: (row) => row.id === 'spatial render_mode sss_mode_skin',
      what: "`sss_mode_skin` defines `SSS_MODE_SKIN` (`scene_shader_forward_clustered.cpp:869`). The light function then weights the transmittance with Godot's six-Gaussian skin profile in place of one falloff (`scene_forward_lights_inc.glsl:138-150`), and the profile tints the light, so `SSS_TRANSMITTANCE_COLOR` gives only its alpha. The separate specular pass stores `SSS_STRENGTH` negated (`scene_forward_clustered.glsl:2964-2966`), and the screen-space scattering then blurs that surface with the skin kernel (`subsurface_scattering.glsl:169-175`). On gl_compatibility the mode changes nothing, as Godot's GLES3 scene shader reads no `SSS_MODE_SKIN`.",
      tsl: "the template's light function and separate specular pass with `SSS_MODE_SKIN`, and the scattering's skin kernel",
    },
    {
      heading: 'Particle trails: `particle_trails`',
      rows: (row) => row.id === 'spatial render_mode particle_trails',
      what: "`particle_trails` defines `USE_PARTICLE_TRAILS` (`scene_shader_forward_clustered.cpp:857`). A trail mesh then draws once per particle: Forward+ divides the instance count by the trail's sections (`render_forward_clustered.cpp:597-599`) and puts the section count in the instance flags (`:4360-4361`). The vertex stage reads each bone of the mesh as one section of that particle's rows, and blends the sections' transforms and colours by the bone weights (`scene_forward_clustered.glsl:266-303`). `INSTANCE_CUSTOM` is the first section's. A material without the mode draws the whole mesh at each section. On gl_compatibility Godot warns that trails need Forward+ or Mobile (`material_storage.cpp:3113-3115`).",
      tsl: "the template's MultiMesh rows with `USE_PARTICLE_TRAILS`, read from the particle copy stage",
    },
    {
      heading: 'The ambient light modes: `specular_occlusion_disabled` and `shadow_to_opacity`',
      rows: (row) =>
        ['spatial render_mode specular_occlusion_disabled', 'spatial render_mode shadow_to_opacity'].includes(
          row.id
        ),
      what: "The template dims the sky's reflection by the luminance of the ambient light after `AO`, unless `specular_occlusion_disabled` is set (`scene_forward_clustered.glsl:2122-2164`). The project setting `rendering/reflections/specular_occlusion/enabled` off sets it for every surface. `transpileSpatial` takes it as `sceneShading.hasSpecularOcclusion`, true when left out. `shadow_to_opacity` takes the lesser of `ALPHA` and the length of the ambient light as the alpha, and skips the alpha scissor of the opaque pass (`scene_forward_clustered.glsl:1381-1434, 2776-2795`).",
      tsl: "the template's ambient light code",
    },
    {
      heading: 'The light function `light()`',
      rows: (row) => row.id.startsWith('spatial.light.'),
      what: "`light()` replaces Godot's light function for each light (`scene_forward_lights_inc.glsl:85-132`). It reads the fragment's `NORMAL`, `VIEW`, `UV`, `UV2`, `ALBEDO`, `ALPHA`, `BACKLIGHT`, `METALLIC` and `ROUGHNESS`, the light's `LIGHT` direction, `LIGHT_COLOR`, `ATTENUATION`, `SPECULAR_AMOUNT` and `LIGHT_IS_DIRECTIONAL`, and the matrices, `VIEWPORT_SIZE`, `FRAGCOORD` and `SCREEN_UV`. It adds its light to `DIFFUSE_LIGHT` and `SPECULAR_LIGHT`, which start at 0 for each pixel. `LIGHT_COLOR` is the light's colour times its energy and PI, and `ATTENUATION` its shadow, 1 for a light that casts none.",
      tsl: "the template's `light_compute` with the shader's `light()` in its code slot",
    },
    {
      heading: 'The fragment and the view in `fragment()`',
      rows: (row) =>
        ['VERTEX', 'LIGHT_VERTEX', 'FRAGCOORD', 'FRONT_FACING', 'VIEW', 'SCREEN_UV']
          .map((name) => `spatial.fragment.${name}`)
          .includes(row.id),
      what: "`VERTEX` is the fragment's position in view space and `VIEW` the unit vector from it to the camera. `LIGHT_VERTEX` starts as `VERTEX`, and only the light reads a write to it. `FRAGCOORD` is the pixel's centre and its depth, with y down as Vulkan has it. `SCREEN_UV` is `FRAGCOORD.xy` over the viewport's size. `FRONT_FACING` is true for a face Godot sees from the front.",
      tsl: "the template's locals, `gl_FragCoord` as Vulkan's and three's `frontFacing`",
    },
    {
      heading: 'Constants and the global built-ins',
      rows: (row) => /^spatial\.(constants|global)\./.test(row.id),
      what: "`PI`, `TAU` and `E` are numbers. Godot's colour pass writes linear colour with Vulkan's depth, so `OUTPUT_IS_SRGB` is false, `CLIP_SPACE_FAR` is 0 and `IS_MULTIVIEW` is false. `EXPOSURE` is 1 over the camera's exposure normalisation, which is 1 with no camera attributes. `IN_SHADOW_PASS` is false in the colour pass. `TIME` is the scene's time in seconds, which rolls over as the sky's does.",
      tsl: "the template's text for each built-in, and the scene data's time, exposure and flags",
    },
    {
      heading: 'Varyings',
      rows: (row) => ['varying', 'flat', 'smooth'].includes(row.id),
      what: '`varying flat int band;` declares a value that `vertex()` writes and `fragment()` reads. Godot declares a varying that the vertex stage writes, or that no stage writes, as an `out` of the vertex stage and an `in` of the fragment stage, `flat` when the shader says so (`shader_compiler.cpp:688-737`). A `smooth` varying interpolates, as one with no qualifier does. A varying that `fragment()` writes is a global of the fragment stage only. Godot refuses a `bool` varying in `vertex()`, and declares none that no stage writes. Once the text is read, Godot refuses an integer varying that is not `flat`, unless `fragment()` assigns it first, and a shader whose varyings take more than 32 slots (`shader_language.cpp:11028`). Each element takes a slot, and each column of a matrix. The template of the renderer takes 15 slots first in `spatial` and 9 in `canvas_item`, so a spatial shader holds at most a `vec4[17]` array. On `gl_compatibility` the template takes no slot and Godot asks the GL driver for the limit (`config.cpp:121`): the shading of `installGodotShading(renderer, { renderingMethod: "gl_compatibility" })` reads the limit from the context of the renderer, and refuses a shader over it with the message of Godot. `transpileSpatial` takes the limit as `glVaryings: glVaryingSlots(renderer.getContext())`, and 32 when left out. WebGL gives at least 15 slots, and 31 in the test Chromium, where the unshaded template links a `vec4[25]` array. A program the GPU refuses reaches `onTranslatorFault` of the material as a `TranslatorFault` with the log of the driver. A hook in `renderer.debug.onShaderError`, set before or after `installGodotShading`, still gets each refused program.',
      tsl: 'a TSL varying for each varying, `flat` as Godot declares it, and one varying for each element of an array, as three declares no array varying',
    },
  ],
};

const HEAD_CHAPTER = {
  file: 'head.md',
  title: 'The shader head and the processor functions',
  intro:
    "A shader opens with `shader_type`, then holds render modes, stencil modes, uniforms, varyings, constants, structs and functions in any order. The processor functions are the functions Godot calls itself: `vertex()`, `fragment()` and `light()` of `spatial` and `canvas_item`, `start()` and `process()` of `particles`, `sky()` and `fog()`. Each one links into a slot of the type's template. A text with no head is read as Godot reads a `canvas_item`, which is how the probes run. The parser keeps Godot's rules and messages for every form below, and a set of whole shaders checks them against Godot's verdicts.",
  sections: [
    {
      heading: 'The shader type',
      rows: (row) => /^shader_type( \w+)?$|^NODE_TYPE_SHADER$/.test(row.id),
      what: "`shader_type spatial;` names the type: `spatial`, `canvas_item`, `particles`, `sky` or `fog`. Godot refuses a second head and a head with no `;`, at the line of the type. The type decides which processor functions, built-ins, stage functions, render modes and stencil modes the shader has. Godot's rendering server compiles no shader of a type it does not know, so it shows no message for one. The transpiler refuses it with the message of Godot's shader editor.",
      tsl: 'the functions of the shader, which the template of the type links: the sky template now, and the others with their own slices',
    },
    {
      heading: 'Processor functions',
      rows: (row) => row.id === 'NODE_TYPE_FUNCTION',
      what: 'A processor function takes no arguments and returns `void`, and Godot refuses it once it is defined twice. No call reaches it, and its name is no value. Godot refuses `return` anywhere in it. `discard` stands only in `fragment()` and `light()` of `spatial` and `canvas_item`, and in the other functions of those two types. `vertex()` may not reach a derivative function, a stage function or `discard`, in its own body or in a function it calls. A varying that `vertex()` writes before such a use lets the use pass, as in Godot. `particles` and `fog` refuse the derivatives in every function. A stage function such as `texture_sdf` or `emit_subparticle` takes its exact argument types, with no conversion of a constant.',
      tsl: 'a TSL `Fn` for each function, which the template calls in its stage',
    },
    {
      heading: 'Render modes',
      rows: (row) => row.id === 'render_mode',
      what: '`render_mode unshaded, cull_disabled;` lists modes of the shader type, and a shader may have more than one `render_mode` line. Godot finds a mode by the start of its name, so `unshaded_extra` reads as `unshaded`. Godot refuses a mode of another type, a mode given twice, and two values of one mode such as `blend_mix` and `blend_add`. Each mode is a row of its own, with the template that reads it and the issue that binds it.',
      tsl: 'nothing in the functions: the template of the type reads the modes',
    },
    {
      heading: 'Stencil modes',
      rows: (row) => row.id === 'stencil_mode',
      what: '`stencil_mode read, compare_less, 5;` lists the stencil modes of a `spatial` shader and one reference value, from 0 to 255. Godot refuses a second reference value, a value past 255, and a stencil mode in another type.',
      tsl: 'nothing in the functions: the template of the type reads the modes',
    },
    {
      heading: 'Global constants',
      rows: (row) => row.id === 'const',
      what: '`const float A = 1.5, B = A * 2.0;` outside a function declares constants that every function reads. Each value must be a constant expression, and Godot refuses a sampler, a missing value, a write, and the name of a built-in of the type. A global variable without `const` is refused. GLSL folds a global constant as it folds a local one, so the emitter writes each constant at the start of every function.',
      tsl: 'a TSL `Var` at the start of each function, which starts at its value',
    },
  ],
};

const PREPROCESSOR_CHAPTER = {
  file: 'preprocessor.md',
  title: 'Preprocessor and includes',
  intro: `Godot runs its preprocessor on a shader's text before it parses it (\`shader_preprocessor.cpp\`), and the transpiler runs a port of it (\`preprocessor/\`). The preprocessor removes the comments, reads each \`#\` line, writes only the taken branches and expands the macros. Every line keeps its number, so an error names the line of the original text.

When the preprocessor refuses a text, a game does not show the preprocessor's message: \`Shader::set_code\` hands the text unchanged to the compiler, which refuses it at its first \`#\` with \`Tokenizer: Unknown character #35: '#'\`. The transpiler does the same, so its refusal is Godot's.

A caller passes \`ShaderOptions\` to \`transpileShadingLanguage\` and \`transpileSky\`: \`file\`, the shader's \`res://\` path, \`readInclude\`, which answers the text of a \`.gdshaderinc\` file by its path, and \`renderingMethod\`, the project's \`rendering/renderer/rendering_method\`. \`CURRENT_RENDERER\` is 2 for \`forward_plus\`, 1 for \`mobile\` and 0 for \`gl_compatibility\`, and \`forward_plus\` when the caller gives none.

\`decoders\` lends the Zstandard and Brotli decoders that \`decompress\` in an \`#if\` needs. The package imports only three.js, so an app that needs them installs \`fzstd\` or \`brotli\` and passes their \`decompress\`:

\`\`\`js
import { decompress as zstd } from 'fzstd';
import { decompress as brotli } from 'brotli/decompress';

transpileShadingLanguage(code, { decoders: { zstd, brotli } });
\`\`\`

\`pnpm godot:probes\` records the text Godot's preprocessor makes of each probe of this chapter, and a test checks that the port makes the same text, byte for byte. The random programs hold no directive.`,
  sections: [
    {
      heading: 'Macros',
      rows: rowsWithIds(['#define', '#undef']),
      what: "`#define` makes a macro, with or without arguments, and `#undef` removes one. At the end of each line, each macro in name order replaces its first use, pass after pass, until a pass replaces none. So a macro inside a macro expands, and Godot refuses a line that uses one macro 50 times, as the 51st pass ends the expansion with an error. A body stands between two spaces, `##` joins the words either side, and a `\\` at a line's end continues the body. A macro made after a line of an include still expands in that line, because the including file expands the include's text again. Godot refuses a second `#define` of one name and `#undef` of `CURRENT_RENDERER` and the other built-in defines.",
      tsl: 'none: the preprocessor writes shading language text',
      probes: (probe) => /^(define|undef)-/.test(probe.name),
    },
    {
      heading: 'Conditions',
      rows: rowsWithIds(['#ifdef', '#ifndef', '#else', '#endif']),
      what: '`#ifdef` and `#ifndef` take their branch when a macro is or is not defined, and `#else` takes the other. A skipped branch is not read, so it can hold any text. Godot refuses text after a name, a second `#else`, an `#endif` with no condition and a condition with no `#endif`.',
      tsl: 'none: the preprocessor writes the taken branch',
      probes: (probe) => probe.name.startsWith('condition-'),
    },
    {
      heading: '`#if`, `#elif` and `defined`',
      rows: rowsWithIds(['#if', '#elif', 'defined']),
      what: '`#if` and `#elif` take their branch when the condition is true, and an `#elif` only when no branch before it was taken. Godot first replaces each `defined NAME` and `defined(NAME)` with `true` or `false`, then expands the macros, then runs the text with its Expression class, which the transpiler ports (`godot/expression/`). So a condition can use every Variant operator and constructor, such as `Vector2(1, 2) * 2 == Vector2(2, 4)`. A value is true when it is not its type\'s zero: `0.0`, `""` and `[]` are false. Godot evaluates an `#elif` after a taken branch too, so its errors still show. A failed operation still leaves a value: `1 / 0` leaves the text `Division by zero error`, so `#if 1 / 0` is true, and only a failure that leaves Nil, such as `"a" + 1`, is refused with `Condition evaluation error.`. Godot keeps the end of the last `defined` operand for a bare name at the end of the text, so `defined(A) || defined B` becomes `true || falsefined B`, which Godot refuses with `Condition evaluation error.`. A condition can call the utility functions too, such as `abs`, `lerp`, `max` and `type_convert`, which the transpiler ports from `variant_utility.cpp` (`godot/variant/utility/`). A refused argument still leaves the value the function returns: `floor("x")` leaves a text, so `#if floor("x")` is true. A random draw is Godot\'s only after a `seed` earlier in the same shader, because the editor seeds its generator from the clock: `#if str(seed(5))` then `#if randi() == 3066015881` is true, and a draw before any seed is refused with its row and #1828. `hash` gives Godot\'s `Variant::hash` of every type, so `#if hash("abc") == 193485963` is true. `var_to_str` writes Godot\'s text of every type, typed arrays and dictionaries included, such as `Array[int]([1])`. `str_to_var` reads Godot\'s text of every type, so `#if str_to_var("Vector2(1, 2)").x == 1` is true. An `Object(...)` of a class Godot can make and a `Resource(...)` of a file that `readInclude` finds make a Godot object. The transpiler stops on these with a message that it does not support them yet, and #1953. A class Godot can make is one a game run can make: the editor\'s own classes, such as `EditorDock`, give null. The transpiler cannot read the project\'s uid cache, so a `Resource(...)` of a uid with no file found by its path stops with #1815, even where Godot knows no such uid and gives null. An `Object(...)` of a class Godot cannot make, a `Resource(...)` of a file that `readInclude` does not find, and a parse fault give null, as in Godot. `var_to_bytes` and `bytes_to_var`, with their `_with_objects` forms, write and read Godot\'s bytes of every type, NaN sign bits included. `bytes_to_var` stops the same way on an object id other than 0 and on an object of a class Godot can make, after it reads the properties. It refuses a Signal whose object id is not 0, as `instance_from_id` does. A NodePath holds its names and subnames, as Godot does, so a name read from bytes that holds `/` makes a NodePath other than the one of that text. A condition can read a member or an index, as Godot\'s `Variant::get` does: `Vector2(1, 2).y`, `Color(1, 0, 0).ok_hsl_s`, `"abc"[-1]` and `{"a": 1}["a"]`. A method name read as a member gives Godot\'s bound Callable, such as `Vector2::length`. `weakref` of null or of an object makes a WeakRef object and stops the same way. `weakref` of another type fails Godot\'s argument check. A condition can call a method of the math types (the vectors, Rect2, Rect2i, Color, Plane, AABB, Quaternion, Basis, Transform2D, Transform3D and Projection), as Godot\'s `Variant::callp` does, such as `Vector3(1, 2, 3).cross(Vector3(0, 1, 0))`, in float as Godot\'s `real_t` is. It can call a method of String, StringName and NodePath too, such as `"a,b".split(",").size() == 2` and `"1e3".is_valid_float()`, with Godot\'s own case tables, number spelling and text encodings. A missing argument takes its default. A wrong count of arguments leaves null, so the condition is refused with `Condition evaluation error.`. An argument of a wrong type fails Godot\'s check, but the method still runs on the cast value and leaves it: `Vector2(1, 2).dot("a")` leaves `0.0`. These String calls are refused with their row and #1828, and the shader is not transpiled: `to_multibyte_char_buffer`, because Godot converts with the iconv of the machine it runs on, for an empty encoding name and for a named one; `humanize_size`, because Godot translates its unit into the language of the editor or the game; and a call that makes a String JavaScript cannot hold, which is a code past U+10FFFF, a high surrogate followed by a low one, or a text longer than V8\'s longest string. The message names the condition and the reason, such as `\'#if "a".to_multibyte_char_buffer("UTF-16").size() > 0: to_multibyte_char_buffer, which converts with the iconv of the machine Godot runs on\' is not transpiled yet (#1828)`. A condition can call a method of Array, Dictionary and the ten packed arrays too, such as `[3, 1, 2].max() == 3` and `PackedByteArray([0, 60]).decode_half(0) == 1.0`. A method Callable keeps its base, as Godot\'s shared array does, so `[1, 1, 1].map(PackedByteArray([1, 1]).erase)` gives `[true, true, false]`. `push_back` and `append` of a packed array give `false` on success, as Godot gives its error code as a bool. A sort and a binary search compare as Godot\'s `operator<` does, part by part for a vector or a Color. A typed array refuses a value of another type, as Godot does. A condition can call a method of Callable, Signal and RID too. `bind`, `bindv` and `unbind` wrap a Callable as Godot does, so `[3].has.unbind(2).call(3, 4, 5)` is true, and two binds of one Callable are equal when they bind as many values. A Callable keeps the hash its base had when it was made. A Signal and a Callable have no Object here, so `connect` gives `3` and `rpc` is a call error, as in Godot without an Object. These calls are refused with their row and #1828, and the shader is not transpiled: `pick_random` and `shuffle` before a `seed`, because the editor seeds its generator from the clock; `get_string_from_multibyte_char` of a non-empty array, because Godot converts with the iconv of the machine it runs on; `get_string_from_utf16` of a high surrogate before a unit that is not a surrogate, because Godot then reads memory it never wrote; and `compress`, because the transpiler only decompresses. `decompress` and `decompress_dynamic` read FastLZ with a port of Godot\'s FastLZ, Deflate and GZIP through fflate with the header and checksum checks of zlib, Zstandard and Brotli through the decoders the app lends in `ShaderOptions.decoders`. So `PackedByteArray([5, 104, 101, 108, 108, 111, 32, 224, 9, 5, 4, 119, 111, 114, 108, 100]).decompress(29, 0).get_string_from_ascii()` is `"hello hello hello hello world"`. A stream that fails a check gives an empty array, as in Godot. Zstandard or Brotli with no decoder lent is refused with a message that names the package to install. These are refused with their row and #1828: a buffer too large for this transpiler to allocate in Zstandard or Brotli mode, because whether Godot can allocate it depends on the machine; a FastLZ buffer under 16 bytes that FastLZ fills less of, and a FastLZ stream that reads past its end, because Godot then reads memory it never wrote; `decompress_dynamic` of a Deflate or GZIP stream with bytes after its end, where Godot never returns, unless its output fills its last 16384-byte chunk exactly or a full chunk passes the maximum; and `decompress_dynamic` of a Brotli stream that ends early, where Godot never returns. `rid_allocate_id`, and `instance_from_id` of an id other than 0, answer from the running editor and are refused. A condition that ends Godot with SIGFPE, such as `(-9223372036854775807 - 1) / -1`, is refused.',
      tsl: 'none: the preprocessor writes the taken branch',
      probes: (probe) => /^(if|elif)-/.test(probe.name),
    },
    {
      heading: '`#error` and `#pragma`',
      rows: rowsWithIds(['#error', '#pragma', '#pragma disable_preprocessor']),
      what: '`#error` refuses the shader, unless it stands in a skipped branch. `#pragma disable_preprocessor` stops the preprocessor: the rest of the text goes to the compiler as it is, so a later `#` line is refused and a macro is not expanded. Godot knows no other pragma.',
      tsl: 'none',
      probes: (probe) => /^(error|pragma)-/.test(probe.name),
    },
    {
      heading: '`#include`',
      rows: rowsWithIds(['#include']),
      what: "`#include \"path\"` puts the preprocessed text of a `.gdshaderinc` file in place, between the markers `@@>path` and `@@<path`, which the tokenizer reads to name the include's file and lines in an error. A relative path is relative to the shader's folder. The defines of an include stay for the text after it. A file is included once. Godot refuses a missing file, a cycle and a chain deeper than 25. It finds a cycle by the hash of a file's text, so two files of the same text count as one. An include in a skipped branch is not read.",
      tsl: 'none: the preprocessor writes the included text',
      probes: (probe) => probe.name.startsWith('include-'),
    },
  ],
};

const uniformProbes = (pattern) => (probe) =>
  probe.name.startsWith('uniform-') && pattern.test(probe.name.slice(8));

const UNIFORMS_CHAPTER = {
  file: 'uniforms.md',
  title: 'Uniforms',
  intro: `A uniform is a value the material gives the shader. \`transpileShadingLanguage\` and \`transpileSky\` give back \`parameters\`, one per uniform by name, and \`set\` takes the value as \`ShaderMaterial.set_shader_parameter\` takes it, a Godot Variant. \`textToVariant\` reads one from the text a \`.tres\` or \`.tscn\` file holds:

\`\`\`js
const shader = transpileShadingLanguage('uniform vec4 tint : source_color;\\nvec4 probe() { return tint; }');
shader.parameters.get('tint').set(textToVariant('Color(1, 0.5, 0, 1)'));
\`\`\`

\`set(undefined)\` gives back Godot's own value. The transpiler fills each uniform as Godot's \`update_uniform_buffer\` does (\`material_storage.cpp:741\`): it converts the value to the uniform's type as \`_fill_std140_variant_ubo_value\` does, and a default as \`_fill_std140_ubo_value\` does. A uniform the material does not set reads the shader's default. With no default, a \`source_color\` \`vec3\` or \`vec4\` reads opaque black, a matrix reads the identity, and everything else reads zero. An array element the value has no whole element for reads zero, or the identity for a matrix.

Godot's \`p_use_linear_color\` decides whether a colour goes to linear. It is true for every material but a \`canvas_item\` one, which converts only in a viewport with \`use_hdr_2d\`. \`TranspileOptions.usesLinearColors\` sets it for \`transpileShadingLanguage\`, and a sky always converts (\`sky.cpp:193\`). The probes run both ways.

An array reaches the shader as the bits of one \`uvec4\` per column, as std140 lays it out, and the shader reads each lane back from its bits. So a float array whose first value is NaN reaches the shader whole.`,
  sections: [
    {
      heading: 'Declarations',
      rows: (row) => row.id === 'uniform',
      what: "`uniform type name;` declares a uniform of any value type, with an array size before the name, after it or both, and an optional `= constant` default, which Godot converts to the uniform's type. A precision word is allowed, but not on a bool. Godot refuses an interpolation qualifier, a struct, `void`, a default on an array, a name another uniform, function or built-in has, an assignment to a uniform and a uniform passed as an `out` argument. `global uniform` and `instance uniform` parse, and the transpiler refuses them at their row until they are bound.",
      tsl: 'a `uniform` node of the type, or a `uniformArray` of `uvec4`',
      probes: uniformProbes(/^(default|unset|precision|material|array|computed|in-|as-|refused)/),
    },
    {
      heading: '`group_uniforms`',
      rows: (row) => row.id === 'group_uniforms',
      what: '`group_uniforms name;` or `group_uniforms name.sub;` puts the uniforms after it in a group of the inspector, and `group_uniforms;` closes it. A group changes no value.',
      tsl: 'none: a group is for the inspector',
      probes: uniformProbes(/^group-/),
    },
    {
      heading: 'Colour hints',
      rows: (row) => /^(source_color|color_conversion_disabled)$/.test(row.id),
      what: '`source_color` marks a `vec3` or `vec4` as an sRGB colour, which goes to linear where the material converts colours: its default, and a Color the material sets. `color_conversion_disabled` after it keeps the colour as it is. A Color the material sets on a `vec3` or `vec4` with no hint converts too, as Godot does.',
      tsl: 'the converted value in the uniform',
      probes: uniformProbes(/^color-/),
    },
    {
      heading: 'Editor hints',
      rows: (row) => /^(hint_range|hint_enum)$/.test(row.id),
      what: '`hint_range(min, max, step)` and `hint_enum("a", "b")` tell the inspector how to edit an int or a float. Godot does not clamp the value to the range. A range gets a step of 1 on an int and 0.001 on a float when the text gives none.',
      tsl: 'none: the hint is for the inspector',
      probes: uniformProbes(/^hint-/),
    },
  ],
};

const textureProbes = (pattern) => (probe) =>
  probe.name.startsWith('texture-') && pattern.test(probe.name.slice(8));

const TEXTURES_CHAPTER = {
  file: 'textures.md',
  title: 'Textures',
  intro: `A sampler uniform reads a texture the material gives it. \`set\` takes a three.js \`Texture\` where Godot's \`set_shader_parameter\` takes a \`Texture2D\`, \`Texture3D\`, \`Texture2DArray\` or \`Cubemap\`, a list of them for a sampler array, or null:

\`\`\`js
const shader = transpileShadingLanguage('uniform sampler2D albedo : filter_nearest;\\nvec4 probe(vec2 uv) { return texture(albedo, uv); }');
shader.parameters.get('albedo').set(texture);
\`\`\`

The transpiler picks each texture as Godot's \`update_textures\` does (\`material_storage.cpp:880\`). A sampler the material leaves unset, or sets to null or NIL, reads Godot's 4 by 4 default texture of its hint and type: \`set_shader_parameter\` erases a null value. A Variant reads white. An array element the material's list does not reach, or a null element, reads the element before it, or white for the first. A \`samplerExternalOES\` has no default: while it has no texture, Godot builds no uniform set and does not draw the material. Then \`isDrawable\` of its parameter is false, and the sky's material is not \`visible\`.

Godot keeps the filter and repeat on the sampler, and three keeps them on the texture. So each sampler reads its own copy of the material's texture, which shares the texture's image and holds the sampler's filter, repeat and origin. A copy updates before each render after its texture updates. The binding disposes a copy that no element reads any more, or whose texture is disposed. A copy reads the image with Godot's top-left origin. A \`source_color\` sampler reads the texture through its sRGB view where the material converts colours, as \`p_use_linear_color\` decides.`,
  sections: [
    {
      heading: 'Sampler types',
      rows: (row) => /^[iu]?sampler/.test(row.id),
      what: "A sampler reads a 2D texture, a 2D array, a 3D texture, a cube or a cube array, of floats, ints (`isampler`) or uints (`usampler`). WebGL 2 has no cube array, so a `samplerCubeArray` reads a three.js `DataArrayTexture` with six layers to a cube, in Godot's face order +x, -x, +y, -y, +z, -z. Its read follows Vulkan's cube sampling: a filter footprint past a face edge reads the next face, and at a cube corner the three other texels share the corner's weight. On WebGLRenderer, the node of a 2D array, a cube array or a 3D texture uploads every level of the texture, which three uploads at level 0 only. WebGPURenderer is untested (#1788). Godot refuses `SCREEN_TEXTURE`, `DEPTH_TEXTURE` and `NORMAL_ROUGHNESS_TEXTURE` with its own message. A sampler can be an argument of a function: the transpiler writes the function once for each set of textures its calls pass.",
      tsl: 'a `texture`, `texture3D` or cube texture node per element, and a composite of texel loads for a cube array',
      probes: textureProbes(/^(layers|volume|cube|unsigned|argument|array|removed)/),
    },
    {
      heading: 'Default textures',
      rows: (row) => /^hint_(default_|normal$|roughness_|anisotropy)/.test(row.id),
      what: 'A hint names the texture a sampler reads while the material sets none: `hint_default_black` reads opaque black, `hint_default_transparent` transparent black, `hint_normal` and `hint_roughness_normal` the flat normal (128, 128, 255), and `hint_anisotropy` (255, 128, 255). Every other sampler reads white. A cube and a 3D texture have black, transparent and white only. A cube array reads white under `hint_default_white`, transparent black under `hint_default_transparent`, and opaque black under every other hint. The roughness hints change nothing the shader reads.',
      tsl: "a 4 by 4 texture of Godot's texel",
      probes: textureProbes(/^unset-/),
    },
    {
      heading: 'Back buffers',
      rows: (row) => /^hint_(screen|depth|normal_roughness)_texture$/.test(row.id),
      what: "A spatial sampler with `hint_screen_texture`, `hint_depth_texture` or `hint_normal_roughness_texture` reads a buffer of the frame, not a texture the material sets. The screen and the depth are copies the frame makes after its opaque surfaces and the sky, when a surface the camera sees reads them. The screen copy has Godot's mip levels, each a 2 by 2 box of the level before. A depth read gives Godot's depth, 1 at the near plane. The normal and roughness come from a prepass of the opaque surfaces, and a read decodes them as `normal_roughness_compatibility` does. Each buffer filters and repeats as the uniform's hints say. Before the frame has a copy, a read gives Godot's default: black, the depth of the half float 1.0, or the flat normal. Forward+ refuses `textureProj` of a back buffer, as Godot's GLSL does. A canvas_item reads the canvas's back buffer: the canvas copies its target before the first reader of each layer and at each BackBufferCopy, and blurs Godot's gaussian levels when a reader's filter asks for mipmaps. A reader inside a CanvasGroup or a clip owner reads the canvas as drawn before the group.",
      tsl: 'a texture node over the frame copy, with filtered taps of its levels',
    },
    {
      heading: 'Instance uniforms',
      rows: (row) => /^instance(_index)?$/.test(row.id),
      what: "An `instance uniform` of a spatial or canvas_item shader reads the drawn node's value, its `instance_shader_parameters/<name>`, or the uniform's default where the node sets none. Godot keeps every node's values in one global buffer of `vec4` slots, 16 slots a node, and a draw reads slot `instance_index` past its node's first (`material_storage.cpp:1844-1919`). `InstanceUniforms` holds one node's values over the materials it draws, and `setInstanceUniforms(object, uniforms)` gives each draw of a three object its node's slots. A value writes the lanes of its own Variant type, not of the uniform's, and a colour goes to linear. GLES3 keeps the colour raw, so set `defaultGlobalShaderUniforms().linearisesInstanceColours` to `false` in a gl_compatibility project, before the first `materialsFinish()`.",
      tsl: "a texel fetch of the global buffer texture at the instance data's `instance_uniforms_ofs`",
    },
    {
      heading: 'Global uniforms',
      rows: (row) => row.id === 'global',
      what: "A `global uniform` reads the project's global shader parameter of its name, a `[shader_globals]` entry of `project.godot`, or the override a `ShaderGlobalsOverride` sets. Godot keeps each parameter in the global buffer from its first free slot, in the order the project declares them, and a material holds the parameter's slot index as a `uint` (`shader_compiler.cpp:587`). A name the project lacks reads slot 0. A colour reads as written, never as linear, even with `source_color`. A sampler reads the parameter's texture, the override's first. `defaultGlobalShaderUniforms().parameters` adds, sets, overrides and removes a package user's parameters.",
      tsl: "a texel fetch of the global buffer texture at the material's slot index",
    },
    {
      heading: 'Filter and repeat',
      rows: (row) => /^(filter_|repeat_)/.test(row.id),
      what: "A filter word and a repeat word set the sampler. A sampler without one takes its shader type's default: `filter_linear_mipmap` and `repeat_enable` for spatial, sky and particles, `filter_linear_mipmap` and `repeat_disable` for fog, and `filter_linear` and `repeat_disable` for canvas_item. A filter without `_mipmap` reads level 0 only, at any level `textureLod` asks for. An anisotropic filter sets an anisotropy of 4, from the project's `anisotropic_filtering_level`. Vulkan and WebGL leave the anisotropic filter to the driver, so its texels can differ from Godot's.",
      tsl: "the texture's filters, wrap and anisotropy",
      probes: textureProbes(/^2d-(filter|default|repeat|lod)/),
    },
    {
      heading: 'Texture functions',
      rows: (row) => /^(texture|texelFetch)\w*\(/.test(row.id),
      what: '`texture` samples at a coordinate, with an optional bias. `textureLod` samples a level, `textureGrad` samples with gradients and `texelFetch` reads one texel of a level. `textureSize` gives the size of a level, and `textureQueryLevels` the level count of the texture. `textureQueryLod` gives the level of detail from the derivatives of the coordinate in texels, as Vulkan defines it. `textureGather` reads one channel of the four texels around the coordinate. A cube gathers on the face the direction picks, and a texel past the edge of the face comes from the next face. A 2D array and a cube array keep the layer in the last lane of the coordinate. `textureSize` of a cube array gives `ivec3(width, height, cubes)`, as the GLSL of Godot does, though Godot declares an `ivec2`. A swizzle, a constructor that uses every argument, a component-wise operator or call, and a choice take it. A return, a declaration, or an operator with an `ivec2` is refused, as GLSL refuses it in Godot.',
      tsl: 'the `sample`, `bias`, `level`, `grad`, `load` and `gather` nodes and `textureSize` of a texture node, a uniform for the level count, and a composite for the level of detail and a cube gather',
      probes: textureProbes(/^(2d-texel|2d-size|2d-lod|2d-source|function-)/),
    },
  ],
};

export const GUIDE_CHAPTERS = [
  TYPES_AND_LITERALS,
  ARITHMETIC_CHAPTER,
  BITS_CHAPTER,
  LOGIC_CHAPTER,
  CONSTRUCTORS_CHAPTER,
  ACCESS_CHAPTER,
  ASSIGNMENT_CHAPTER,
  STATEMENTS_CHAPTER,
  FUNCTIONS_CHAPTER,
  BUILT_IN_FUNCTIONS_CHAPTER,
  FOLDING_CHAPTER,
  BIT_FUNCTIONS_CHAPTER,
  PREPROCESSOR_CHAPTER,
  UNIFORMS_CHAPTER,
  TEXTURES_CHAPTER,
  HEAD_CHAPTER,
  SKY_CHAPTER,
  PARTICLES_CHAPTER,
  FOG_CHAPTER,
  SPATIAL_CHAPTER,
  CANVAS_CHAPTER,
];
