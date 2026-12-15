/*
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * Copyright (c) 2001 Robert Penner.
 * MIT licence, see THIRD-PARTY-NOTICES.md.
 */

import type { EnumValue } from '../classdb/enumNames.js';
import { TAU } from '../math/math.js';
import { storedReal as f } from '../math/real.js';
import { EaseType, TransitionType } from './tween.js';

type Curve = (t: number) => number;
type Equation = (t: number, firstHalf: boolean) => number;
type Equations = Record<EnumValue<typeof EaseType>, Equation>;

// OUT_IN and Bounce/Spring IN_OUT compare raw time, which matters for negative durations.
function splitAtRawHalf(first: Curve, second: Curve): Equation {
  return (t, firstHalf) => (firstHalf ? first(2 * t) / 2 : (1 + second(2 * t - 1)) / 2);
}

function splitAtHalf(first: Curve, second: Curve): Curve {
  const halves = splitAtRawHalf(first, second);
  return (t) => halves(t, t < 0.5);
}

function equations(
  enter: Curve,
  exit: Curve = (t) => 1 - enter(1 - t),
  both: Equation = splitAtHalf(enter, exit)
): Equations {
  return {
    [EaseType.IN]: enter,
    [EaseType.OUT]: exit,
    [EaseType.IN_OUT]: both,
    [EaseType.OUT_IN]: splitAtRawHalf(exit, enter),
  };
}

// easing_equations.h:169-208
function expoInOut(t: number): number {
  if (t === 0 || t === 1) return t;
  const exponent = f(10 * f(2 * t - 1));
  return t < 0.5 ? 2 ** exponent / 2 - 0.0005 : (1.0005 * (2 - 2 ** -exponent)) / 2;
}

// easing_equations.h:210-276
function elasticWave(t: number, amplitude: number, period = f(0.3)): number {
  return amplitude * Math.sin((f(t - period / 4) * TAU) / period);
}

function elasticInOut(t: number): number {
  if (t === 0 || t === 1) return t;
  const offset = f(2 * t - 1);
  const amplitude = f(2 ** f(-10 * Math.abs(offset)));
  const wave = elasticWave(offset, amplitude, f(f(0.3) * 1.5)) / 2;
  return t < 0.5 ? -wave : 1 + wave;
}

// easing_equations.h:338-379
const bounceIn: Curve = (t) => 1 - bounceOut(f(1 - t));

function bounceOut(t: number): number {
  if (t < f(1 / 2.75)) return f(f(7.5625 * t) * t);
  if (t < f(2 / 2.75)) return bounceArc(t, 1.5, 0.75);
  if (t < 2.5 / 2.75) return bounceArc(t, 2.25, 0.9375);
  return bounceArc(t, 2.625, 0.984375);
}

function bounceArc(t: number, offset: number, base: number): number {
  const x = f(t - f(offset / 2.75));
  return f(f(f(7.5625 * x) * x) + base);
}

// easing_equations.h:381-415
function back(t: number, s: number): number {
  return f(f(t * t) * f(f(f(s + 1) * t) - s));
}

const backBoth: Curve = (t) => back(t, f(f(1.70158) * f(1.525)));

// easing_equations.h:417-444
const springIn: Curve = (t) => 1 - springOut(1 - t);

function springOut(t: number): number {
  const remaining = f(1 - t);
  return f((Math.sin(t * Math.PI * (0.2 + 2.5 * t ** 3)) * remaining ** 2.2 + t) * (1 + 1.2 * remaining));
}

// tween.cpp:41-54, easing_equations.h:59-444
const table: Record<number, Equations | null> = {
  [TransitionType.LINEAR]: null,
  [TransitionType.SINE]: equations(
    (t) => 1 - Math.cos((t * Math.PI) / 2),
    (t) => Math.sin((t * Math.PI) / 2),
    (t) => (1 - Math.cos(t * Math.PI)) / 2
  ),
  [TransitionType.QUINT]: equations((t) => t ** 5),
  [TransitionType.QUART]: equations((t) => t ** 4),
  [TransitionType.QUAD]: equations(
    (t) => t * t,
    (t) => f(-t * f(t - 2))
  ),
  [TransitionType.EXPO]: equations(
    (t) => (t === 0 ? 0 : 2 ** f(10 * f(t - 1)) - 0.001),
    (t) => (t === 1 ? 1 : 1.001 * (1 - 2 ** f(-10 * t))),
    expoInOut
  ),
  [TransitionType.ELASTIC]: equations(
    (t) => (t === 0 || t === 1 ? t : -elasticWave(f(t - 1), f(2 ** f(10 * f(t - 1))))),
    (t) => (t === 0 || t === 1 ? t : 1 + elasticWave(t, 2 ** f(-10 * t))),
    elasticInOut
  ),
  [TransitionType.CUBIC]: equations((t) => f(f(t * t) * t)),
  [TransitionType.CIRC]: equations((t) => 1 - f(Math.sqrt(f(1 - f(t * t))))),
  [TransitionType.BOUNCE]: equations(bounceIn, bounceOut, splitAtRawHalf(bounceIn, bounceOut)),
  [TransitionType.BACK]: equations(
    (t) => back(t, f(1.70158)),
    undefined,
    splitAtHalf(backBoth, (t) => 1 - backBoth(1 - t))
  ),
  [TransitionType.SPRING]: equations(springIn, springOut, splitAtRawHalf(springIn, springOut)),
} satisfies Record<EnumValue<typeof TransitionType>, Equations | null>;

// tween.cpp:443-451
/** @canonical Evaluate a Tween transition. Nonlinear curves use normalized weights, so scaling can change float rounding. */
export function runEquation(
  transition: number,
  ease: number,
  time: number,
  initial: number,
  delta: number,
  duration: number
): number {
  const d = f(duration);
  const start = f(initial);
  const change = f(delta);
  if (d === 0) return f(start + change);
  const t = f(time);
  const curve = table[transition]?.[ease as EnumValue<typeof EaseType>];
  if (!curve) return f(f(f(change * t) / d) + start);
  return f(start + change * curve(f(t / d), t < d / 2));
}
