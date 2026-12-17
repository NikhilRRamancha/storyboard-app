import type { Vector3 } from '../../../shared/previs'
import type { PrevisShapePart } from '../../../shared/previs-shapes'

export function keyboardTransform<T extends { position: Vector3; rotation: number }>(
  frame: T, tool: 'select' | 'drag', key: string, lockedAxis?: 'x' | 'y' | 'z',
): T | null {
  if (tool === 'select') {
    const direction = key === 'ArrowRight' || key === 'ArrowUp' ? 1
      : key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : 0
    if (!direction) return null
    const angle = frame.rotation + direction * Math.PI / 18
    return { ...frame, rotation: Math.atan2(Math.sin(angle), Math.cos(angle)) }
  }
  const movement: Record<string, Vector3> = {
    ArrowLeft: [-0.1, 0, 0], ArrowRight: [0.1, 0, 0],
    ArrowUp: [0, 0.1, 0], ArrowDown: [0, -0.1, 0],
    w: [0, 0, 0.1], s: [0, 0, -0.1],
  }
  const movementKey = key.length === 1 ? key.toLowerCase() : key
  if (!Object.hasOwn(movement, movementKey)) return null
  const delta = movement[movementKey]
  if (!delta) return null
  const position: Vector3 = [...frame.position]
  for (let axis = 0; axis < 3; axis += 1) {
    if ((lockedAxis === 'x' && axis === 0) || (lockedAxis === 'y' && axis === 1) || (lockedAxis === 'z' && axis === 2)) continue
    if (!delta[axis]) continue
    position[axis] = Math.max(-100, Math.min(100, Math.round((position[axis] + delta[axis]) * 1000) / 1000))
  }
  return position.every((value, axis) => value === frame.position[axis]) ? null : { ...frame, position }
}

export function keyboardShapePartTransform(part: PrevisShapePart, tool: 'select' | 'drag', key: string): PrevisShapePart | null {
  const next = keyboardTransform({ position: part.position, rotation: part.rotationY ?? 0 }, tool, key)
  return next ? {
    ...part, position: next.position, ...(tool === 'select' ? { rotationY: next.rotation } : {}),
  } : null
}
