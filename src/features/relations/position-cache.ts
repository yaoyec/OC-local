export interface GraphPoint {
  x: number
  y: number
}

/**
 * Session-scoped node positions.
 *
 * The force layout is deterministic, but it reacts to edges: adding or deleting one relation used
 * to re-run the simulation and move every card. Positions therefore live here, outside the
 * component, so data refreshes and view switches keep the graph exactly where the user left it.
 */
const positions = new Map<string, GraphPoint>()

export function readPosition(id: string): GraphPoint | undefined {
  return positions.get(id)
}

export function hasPosition(id: string): boolean {
  return positions.has(id)
}

export function rememberPosition(id: string, point: GraphPoint): void {
  positions.set(id, { x: point.x, y: point.y })
}

export function clearPositions(): void {
  positions.clear()
}

/** Drops entries that no longer exist anywhere in the graph, keeping hidden ones intact. */
export function prunePositions(knownIds: ReadonlySet<string>): void {
  for (const id of positions.keys()) {
    if (!knownIds.has(id)) positions.delete(id)
  }
}

export function positionCount(): number {
  return positions.size
}
