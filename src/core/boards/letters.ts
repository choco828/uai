export function letterAt(index: number): string {
  if (!Number.isSafeInteger(index) || index < 0) throw new Error("案の文字の番号が正しくありません");
  let value = index;
  let result = "";
  do {
    result = String.fromCharCode(65 + (value % 26)) + result;
    value = Math.floor(value / 26) - 1;
  } while (value >= 0);
  return result;
}
