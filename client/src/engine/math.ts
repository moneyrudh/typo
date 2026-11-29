export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
export const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

/**
 * Height over a jump that peaks `apex` above the start and ends `drop` from it (negative for
 * a lower landing), at flight fraction f: y = a·f − b·f² with a − b = drop and peak a²/4b,
 * the parabola of a body under gravity. Needs apex > max(0, drop).
 */
export function ballistic(f: number, drop: number, apex: number): number {
  const k = 2 * apex - drop;
  const b = k + Math.sqrt(k * k - drop * drop);
  const a = b + drop;
  return a * f - b * f * f;
}
