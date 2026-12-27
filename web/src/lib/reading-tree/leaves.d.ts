export type Season = 'Spring' | 'Summer' | 'Fall' | 'Winter'
export const seasons: readonly Season[]

export type TreeNode = {
  paper: { id: string }
  i: number
  x: number
  y: number
  r: number
}

export function paintLeaves(
  context: CanvasRenderingContext2D,
  nodes: TreeNode[],
  style: 'Autumn Maple',
  width: number,
  height: number,
  view: { yaw: number; zoom: number; season: Season; focus: string; growth: Map<string, number> },
  time: number,
  dark: boolean,
): void
