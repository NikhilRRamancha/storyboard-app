import { sampleActor, sampleCamera, type PrevisDocument } from './previs.js'

export type PrevisEditInterval = { start: number; end: number }

export function markDirectionDivergence(previous: PrevisDocument | null, next: PrevisDocument): PrevisDocument {
  if (!previous?.direction) return next
  const changed = !equivalent(
    [previous.duration, previous.aspect, previous.actors, previous.cameras, previous.shots, previous.environmentReference],
    [next.duration, next.aspect, next.actors, next.cameras, next.shots, next.environmentReference],
  )
  return {
    ...next,
    direction: {
      ...previous.direction,
      lockedShotIds: next.direction?.lockedShotIds ?? previous.direction.lockedShotIds,
      diverged: previous.direction.diverged || changed,
    },
  }
}

function equivalent(left: unknown, right: unknown): boolean {
  if (typeof left === 'number' && typeof right === 'number') return Math.abs(left - right) < 1e-7
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((value, index) => equivalent(value, right[index]))
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    const a = Object.entries(left)
    const b = Object.entries(right)
    return a.length === b.length && a.every(([key, value]) => key in right && equivalent(value, Reflect.get(right, key)))
  }
  return left === right
}

export function assertPrevisEditScope(current: PrevisDocument, next: PrevisDocument, interval?: PrevisEditInterval): void {
  const locked = current.shots.filter((shot) => current.direction?.lockedShotIds.includes(shot.id))
  if (!interval && !locked.length) return
  if (interval && (!Number.isFinite(interval.start) || !Number.isFinite(interval.end)
    || interval.start < 0 || interval.end <= interval.start || interval.end > current.duration)) {
    throw new Error('Choose an edit interval inside the preview duration.')
  }
  if (current.duration !== next.duration || current.aspect !== next.aspect || current.environmentReference !== next.environmentReference) {
    throw new Error('Interval edits and pinned shots must preserve duration, frame shape and the environment reference.')
  }
  if (current.actors.length !== next.actors.length) throw new Error('Adding or removing objects would also change protected intervals. Use a whole-scene edit with no pinned shots.')
  const protectedIntervals = [
    ...(interval ? [{ start: 0, end: interval.start }, { start: interval.end, end: current.duration }].filter((part) => part.end > part.start) : []),
    ...locked.map(({ start, end }) => ({ start, end })),
  ]
  const protectedTimes = (left: { time: number }[], right: { time: number }[], part: PrevisEditInterval) => [
    part.start, part.end,
    ...left.concat(right).filter((frame) => frame.time >= part.start && frame.time <= part.end).map((frame) => frame.time),
  ]
  for (const actor of current.actors) {
    const edited = next.actors.find((item) => item.id === actor.id)
    if (!edited) throw new Error('An existing actor was removed from a protected interval.')
    const { keyframes: originalFrames, ...originalObject } = actor
    const { keyframes: editedFrames, ...editedObject } = edited
    if (!equivalent(originalObject, editedObject)) throw new Error(`Object "${actor.name}" changed outside its editable animation interval.`)
    for (const part of protectedIntervals) {
      if (protectedTimes(originalFrames, editedFrames, part).some((time) => !equivalent(sampleActor(originalFrames, time), sampleActor(editedFrames, time)))) {
        throw new Error(`Object "${actor.name}" animation changed in a protected interval.`)
      }
    }
  }
  const clippedShots = (doc: PrevisDocument, part: PrevisEditInterval) => doc.shots
    .filter((shot) => shot.end > part.start && shot.start < part.end)
    .map((shot) => ({ ...shot, start: Math.max(shot.start, part.start), end: Math.min(shot.end, part.end) }))
  for (const part of protectedIntervals) {
    if (!equivalent(clippedShots(current, part), clippedShots(next, part))) throw new Error('Camera cuts changed in a protected interval.')
    const cameras = new Set(current.shots.filter((shot) => shot.end > part.start && shot.start < part.end).map((shot) => shot.cameraId))
    for (const camera of current.cameras.filter((item) => cameras.has(item.id))) {
      const edited = next.cameras.find((item) => item.id === camera.id)
      if (!edited || protectedTimes(camera.keyframes, edited.keyframes, part).some((time) => !equivalent(sampleCamera(camera.keyframes, time), sampleCamera(edited.keyframes, time)))) {
        throw new Error(`Camera "${camera.name}" changed in a protected interval.`)
      }
    }
  }
}
