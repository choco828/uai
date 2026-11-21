export interface GridRegion { x: number; y: number; width: number; height: number; cellCount: number; cells: number[] }

export function gridRegions(cells: boolean[], cols: number, rows: number, limit = 10): GridRegion[] {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols <= 0 || rows <= 0 || limit <= 0) return [];
  const visited = new Set<number>();
  const regions: GridRegion[] = [];
  for (let index = 0; index < Math.min(cells.length, cols * rows); index += 1) {
    if (!cells[index] || visited.has(index)) continue;
    regions.push(collectRegion(index, cells, cols, rows, visited));
  }
  return regions.sort((a, b) => b.cellCount - a.cellCount || a.y - b.y || a.x - b.x).slice(0, limit);
}

function collectRegion(start: number, cells: boolean[], cols: number, rows: number, visited: Set<number>): GridRegion {
  const queue = [start]; const found: number[] = [];
  visited.add(start);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const index = queue[cursor]; found.push(index);
    const x = index % cols; const y = Math.floor(index / cols);
    for (const [nextX, nextY] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nextX < 0 || nextY < 0 || nextX >= cols || nextY >= rows) continue;
      const next = nextY * cols + nextX;
      if (!cells[next] || visited.has(next)) continue;
      visited.add(next); queue.push(next);
    }
  }
  const xs = found.map((index) => index % cols); const ys = found.map((index) => Math.floor(index / cols));
  const minX = Math.min(...xs); const maxX = Math.max(...xs); const minY = Math.min(...ys); const maxY = Math.max(...ys);
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1, cellCount: found.length, cells: found };
}
