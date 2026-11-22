import type { DevicePreset } from "../../core/devices.js";
import { rateToSlider, sliderToRate } from "../../shared/speed.js";

export class Toolbar {
  private paused = false;
  private rejectArmed = false;
  private rejectTimer: number | undefined;
  private devices: DevicePreset[] = [];

  constructor(
    private readonly onDevice: (device: DevicePreset) => void,
    private readonly onSync: (enabled: boolean) => void,
    private readonly onRate: (rate: number) => void,
    private readonly onPause: (paused: boolean) => void,
    private readonly onStep: () => void,
    private readonly onSeek: (ms: number) => void,
    private readonly onCopyToBefore: () => void,
    private readonly onAdopt: () => void,
    private readonly onReject: () => void
  ) {
    const sync = document.querySelector("#sync-toggle") as HTMLButtonElement;
    sync.addEventListener("click", () => {
      const enabled = sync.getAttribute("aria-pressed") !== "true";
      sync.setAttribute("aria-pressed", String(enabled));
      sync.textContent = enabled ? "同期 ON" : "同期 OFF";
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
      pause.textContent = this.paused ? "再生" : "一時停止";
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
    document.querySelector("#copy-to-before")?.addEventListener("click", () => this.onCopyToBefore());
    document.querySelector("#adopt")?.addEventListener("click", () => this.onAdopt());
    const reject = document.querySelector("#reject") as HTMLButtonElement;
    reject.addEventListener("click", () => this.armReject(reject));
  }

  setAnimationMax(maxMs: number): void {
    const seek = document.querySelector("#seek") as HTMLInputElement;
    seek.max = String(Math.max(1, maxMs));
  }

  setDevices(devices: DevicePreset[], defaultDevice: string): void {
    this.devices = [...devices];
    const deviceSelect = document.querySelector("#device") as HTMLSelectElement;
    deviceSelect.replaceChildren();
    for (const device of this.devices) {
      const option = document.createElement("option");
      option.value = device.id;
      option.textContent = device.name;
      deviceSelect.append(option);
    }
    deviceSelect.value = defaultDevice;
    deviceSelect.onchange = () => {
      const device = this.devices.find((item) => item.id === deviceSelect.value);
      if (device) this.onDevice(device);
    };
    const initial = this.devices.find((item) => item.id === defaultDevice) || this.devices[0];
    if (initial) this.onDevice(initial);
  }

  private armReject(button: HTMLButtonElement): void {
    if (!this.rejectArmed) {
      this.rejectArmed = true;
      button.textContent = "本当に戻しますか?";
      this.rejectTimer = window.setTimeout(() => {
        this.rejectArmed = false;
        button.textContent = "却下";
      }, 3000);
      return;
    }
    if (this.rejectTimer) window.clearTimeout(this.rejectTimer);
    this.rejectArmed = false;
    button.textContent = "却下";
    this.onReject();
  }
}

function showSeek(ms: number): void {
  const output = document.querySelector("#seek-output");
  if (output) output.textContent = `${Math.round(ms)} ms`;
}
