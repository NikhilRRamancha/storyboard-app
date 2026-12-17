import { previsRunLean, sampleActor, type PrevisActor, type Vector3 } from '../../../shared/previs'
import { previsPrimitiveCenterY } from '../../../shared/previs-shapes'

export type AimNode = { id: string; label: string; position: Vector3 }
export type ProjectedAimNode = AimNode & { screen: [number, number]; depth: number }

export function actorAimNodes(actors: PrevisActor[], time: number): AimNode[] {
  return actors.flatMap((actor) => {
    const frame = sampleActor(actor.keyframes, time)
    const seatedOffset = frame.pose === 'sit' ? -0.45 : 0
    const pitch = actor.kind === 'cast' && frame.pose === 'run' ? previsRunLean : 0
    const anchors: { id: string; label: string; position: Vector3 }[] = actor.kind === 'cast'
      ? [
        { id: 'head', label: 'Head', position: [0, 1.72 + seatedOffset, 0] },
        { id: 'chest', label: 'Chest', position: [0, 1.2 + seatedOffset, 0] },
        { id: 'hips', label: 'Hips', position: [0, 0.8 + seatedOffset, 0] },
      ]
      : actor.kind === 'custom'
        ? (actor.customShape?.parts ?? []).map((part) => ({ id: part.id, label: part.name, position: part.position }))
        : [
          { id: 'center', label: 'Center', position: [0, previsPrimitiveCenterY[actor.kind], 0] },
          { id: 'top', label: 'Top', position: [0, previsPrimitiveCenterY[actor.kind] * 2, 0] },
          { id: 'base', label: 'Base', position: [0, 0, 0] },
        ]
    return anchors.flatMap((anchor): AimNode[] => {
      const [localX, localY, localZ] = anchor.position
      const x = localX * actor.scale[0]
      const y = (localY * Math.cos(pitch) - localZ * Math.sin(pitch)) * actor.scale[1]
      const z = (localY * Math.sin(pitch) + localZ * Math.cos(pitch)) * actor.scale[2]
      const position: Vector3 = [
        frame.position[0] + x * Math.cos(frame.rotation) + z * Math.sin(frame.rotation),
        frame.position[1] + y,
        frame.position[2] - x * Math.sin(frame.rotation) + z * Math.cos(frame.rotation),
      ]
      if (position.some((value) => value < -100 || value > 100)) return []
      return [{ id: JSON.stringify([actor.id, anchor.id]), label: `${actor.name} · ${anchor.label}`, position }]
    })
  })
}

export function nearestAimNode(
  nodes: ProjectedAimNode[], point: [number, number], radius = 20,
): AimNode | null {
  let nearest: ProjectedAimNode | null = null
  let distance = radius * radius
  for (const node of nodes) {
    if (node.depth < -1 || node.depth > 1) continue
    const next = (node.screen[0] - point[0]) ** 2 + (node.screen[1] - point[1]) ** 2
    if (next < distance || (next === distance && (!nearest || node.depth < nearest.depth))) {
      nearest = node
      distance = next
    }
  }
  return nearest
}
