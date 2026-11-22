export function applyAnimationRate(rate: number, paused: boolean): void {
  for (const animation of document.getAnimations()) {
    animation.playbackRate = rate;
    if (paused) animation.pause();
  }
}

export function resumeAnimations(): void {
  for (const animation of document.getAnimations()) {
    if (animation.playState === "paused") animation.play();
  }
}

export function animationMax(group: Animation[]): number {
  let maxMs = 0;
  for (const animation of group) {
    const end = animation.effect?.getComputedTiming().endTime;
    if (typeof end === "number") maxMs = Math.max(maxMs, end);
  }
  return maxMs;
}
