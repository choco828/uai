import { setIcon } from "./icons.js";
import { rateToSlider, sliderToRate } from "../../shared/speed.js";

export class Toolbar {
  private paused = false;

  constructor(
    private readonly onSync: (enabled: boolean) => void,
    private readonly onRate: (rate: number) => void,
    private readonly onPause: (paused: boolean) => void,
    private readonly onStep: () => void,
    private readonly onSeek: (ms: number) => void
  ) {
    const sync = document.querySelector("#sync-toggle") as HTMLButtonElement;
    sync.addEventListener("click", () => {
      const enabled = sync.getAttribute("aria-pressed") !== "true";
      sync.setAttribute("aria-pressed", String(enabled));
      setIcon(sync, enabled ? "link" : "link-off", enabled ? "変更前と変更後の操作を同期中(押すと切る)" : "同期を切っています(押すと同期する)");
      this.onSync(enabled);
    });

    const rate = document.querySelector("#rate") as HTMLInputElement;
    const output = document.querySelector("#rate-output") as HTMLOutputElement;
    rate.addEventListener("input", () => {
      const snapped = sliderToRate(Number(rate.value));
      rate.value = String(Math.round(rateToSlider(snapped)));
      output.textContent = `${snapped.toFixed(2)}×`;
      this.onRate(snapped);
    });

    const pause = document.querySelector("#pause") as HTMLButtonElement;
    pause.addEventListener("click", () => {
      this.paused = !this.paused;
      setIcon(pause, this.paused ? "play" : "pause", this.paused ? "再生" : "一時停止");
      document.querySelector("#step")?.toggleAttribute("disabled", !this.paused);
      (document.querySelector("#seek") as HTMLInputElement).disabled = !this.paused;
      this.onPause(this.paused);
    });
    document.querySelector("#step")?.addEventListener("click", () => this.onStep());
    document.querySelector("#seek")?.addEventListener("input", (event) => {
      const ms = Number((event.target as HTMLInputElement).value);
      showSeek(ms);
      this.onSeek(ms);
    });
  }

  setAnimationMax(maxMs: number): void {
    const seek = document.querySelector("#seek") as HTMLInputElement;
    seek.max = String(Math.max(1, maxMs));
  }

}

function showSeek(ms: number): void {
  const output = document.querySelector("#seek-output");
  if (output) output.textContent = `${Math.round(ms)} ms`;
}
