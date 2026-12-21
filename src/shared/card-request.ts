export function buildCardRequestText(board: string, letter: string, instructionCount = 0): string {
  const base = letter === "original"
    ? `UAI のお題 ${board} に案を置いてください。(uai board show ${board} で内容を確認し、uai variant add で置く。model と effort には自分のモデル名とエフォートを書く)`
    : `UAI のお題 ${board} の案 ${letter} をもとに、新しい案を置いてください。(uai board show ${board} で内容を確認し、uai variant add で置く。model と effort には自分のモデル名とエフォートを書く)`;
  return instructionCount > 0 ? `${base}\nカードのモック修正(${instructionCount} 件)も反映してください。` : base;
}
