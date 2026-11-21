export type MappingStatus = "ok" | "missing" | "ambiguous";

export interface MappingItem {
  page: string;
  id: string;
  target: string;
  status: MappingStatus;
  files?: string[];
  detail?: string;
}

export interface MappingReport {
  target: string;
  duplicateIds: Array<{ page: string; id: string }>;
  noTarget: Array<{ page: string; id: string }>;
  mappings: MappingItem[];
  truncated: boolean;
  scannedFiles: number;
}

export interface SourceFile { absolute: string; relative: string }
export interface ScanResult { files: SourceFile[]; truncated: boolean; scannedFiles: number }

export interface RealCompareInput {
  screen: string;
  source: "android" | "image" | "url";
  imagePath?: string;
  url?: string;
  device?: string;
  crop?: { top?: number; bottom?: number };
}

export interface RealRegion {
  box: [number, number, number, number];
  differenceRate: number;
  elements: Array<{ id: string; target?: string; overlap: number }>;
  mockImage?: string;
  realImage?: string;
}

export interface RealReport {
  id: string;
  createdAt: string;
  screen: string;
  source: RealCompareInput["source"];
  device: string;
  differenceRate: number;
  aspectWarning: boolean;
  regions: RealRegion[];
  images: { real: string; mock: string; diff: string };
}
