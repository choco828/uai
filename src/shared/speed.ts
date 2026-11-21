export function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.min(4, Math.max(0.05, rate));
}

export function snapRate(rate: number): number {
  const clamped = clampRate(rate);
  for (const snap of [0.25, 0.5, 1, 2]) {
    if (Math.abs(clamped - snap) / snap <= 0.0401) return snap;
  }
  return clamped;
}

export function rateToSlider(rate: number): number {
  const r = clampRate(rate);
  const min = Math.log(0.05);
  const max = Math.log(4);
  return (Math.log(r) - min) / (max - min) * 1000;
}

export function sliderToRate(position: number): number {
  const p = Math.min(1000, Math.max(0, position)) / 1000;
  return snapRate(Math.exp(Math.log(0.05) + p * (Math.log(4) - Math.log(0.05))));
}
