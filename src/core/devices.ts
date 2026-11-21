export interface DevicePreset {
  id: string;
  name: string;
  width: number;
  height: number;
  safeArea: { top: number; right: number; bottom: number; left: number };
  radius: number;
  dpr: number;
}

export const DEVICES: DevicePreset[] = [
  { id: "pixel8", name: "Pixel 8", width: 412, height: 915, safeArea: { top: 24, right: 0, bottom: 0, left: 0 }, radius: 28, dpr: 2.625 },
  { id: "iphone15", name: "iPhone 15", width: 393, height: 852, safeArea: { top: 59, right: 0, bottom: 34, left: 0 }, radius: 55, dpr: 3 },
  { id: "game-portrait", name: "ゲーム縦 1080×1920", width: 360, height: 640, safeArea: { top: 0, right: 0, bottom: 0, left: 0 }, radius: 0, dpr: 3 },
  { id: "game-landscape", name: "ゲーム横 1920×1080", width: 640, height: 360, safeArea: { top: 0, right: 0, bottom: 0, left: 0 }, radius: 0, dpr: 3 },
  { id: "desktop", name: "デスクトップ", width: 1440, height: 900, safeArea: { top: 0, right: 0, bottom: 0, left: 0 }, radius: 0, dpr: 1 }
];
