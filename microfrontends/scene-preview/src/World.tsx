import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useThree, type RootState, type ThreeEvent } from '@react-three/fiber'
import { Line, OrbitControls, PerspectiveCamera, TransformControls } from '@react-three/drei'
import { CanvasTexture, Group, Plane, Quaternion, Raycaster, Vector2, Vector3 as ThreeVector3, type PerspectiveCamera as ThreePerspectiveCamera } from 'three'
import {
  previsRunLean, previewFov, sampleActor, sampleCamera,
  type ActorFrame, type CameraFrame, type CameraTrack, type PrevisActor, type PrevisDocument, type Vector3,
} from '../../../shared/previs'
import { previsPrimitiveCenterY, previsShapeKinds, type PrevisShapeDefinition, type PrevisShapeKind, type PrevisShapePart } from '../../../shared/previs-shapes'
import { actorAimNodes, nearestAimNode, type AimNode, type ProjectedAimNode } from './aim-snapping'

export type PrevisTool = 'select' | 'drag'

export class PreviewBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' }
  static getDerivedStateFromError(error: Error) { return { error: error.message } }
  componentDidCatch(error: Error) { console.error('3D scene preview failed:', error) }
  render() {
    return this.state.error
      ? <div className="previs-error" role="alert">The 3D viewport could not start: {this.state.error}. Check that WebGL is enabled in your browser.</div>
      : this.props.children
  }
}

type PointerCaptureTarget = {
  hasPointerCapture(pointerId: number): boolean
  setPointerCapture(pointerId: number): void
  releasePointerCapture(pointerId: number): void
}

function isPointerCaptureTarget(target: unknown): target is PointerCaptureTarget {
  return typeof target === 'object' && target !== null
    && 'hasPointerCapture' in target && typeof target.hasPointerCapture === 'function'
    && 'setPointerCapture' in target && typeof target.setPointerCapture === 'function'
    && 'releasePointerCapture' in target && typeof target.releasePointerCapture === 'function'
}

function boundedCoordinate(value: number) {
  return Math.max(-100, Math.min(100, value))
}

function ObjectLabel({ text, selected, position }: { text: string; selected: boolean; position: Vector3 }) {
  const texture = useMemo(() => {
    const canvas = window.document.createElement('canvas')
    canvas.width = 512
    canvas.height = 80
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas text rendering is unavailable.')
    context.fillStyle = '#101117'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.strokeStyle = selected ? '#dbb878' : '#4b505d'
    context.lineWidth = 4
    context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4)
    context.fillStyle = selected ? '#dbb878' : '#f4f3ef'
    context.font = '30px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text.length > 24 ? `${text.slice(0, 23)}...` : text, 256, 40, 480)
    return new CanvasTexture(canvas)
  }, [text, selected])
  useEffect(() => () => texture.dispose(), [texture])
  return <sprite position={position} scale={[1.7, 0.27, 1]}>
    <spriteMaterial map={texture} transparent depthTest={false} />
  </sprite>
}

function Mannequin({ color, pose, time }: { color: string; pose: ActorFrame['pose']; time: number }) {
  const running = pose === 'run'
  const stride = pose === 'walk' || running ? Math.sin(time * (running ? 14 : 8)) * (running ? 0.95 : 0.6) : 0
  const sitting = pose === 'sit'
  return <group position={[0, sitting ? -0.45 : 0, 0]} rotation={[running ? previsRunLean : 0, 0, 0]}>
    <mesh position={[0, 1.72, 0]} castShadow><sphereGeometry args={[0.18, 16, 12]} /><meshStandardMaterial color={color} /></mesh>
    <mesh position={[0, 1.2, 0]} castShadow><capsuleGeometry args={[0.22, 0.42, 4, 12]} /><meshStandardMaterial color={color} /></mesh>
    {[-1, 1].map((side) => <group key={side}>
      <group position={[side * 0.13, 0.8, 0]} rotation={[sitting ? -Math.PI / 2 : stride * side, 0, 0]}>
        <mesh position={[0, -0.2, 0]} castShadow><capsuleGeometry args={[0.085, 0.25, 4, 8]} /><meshStandardMaterial color={color} /></mesh>
        <group position={[0, -0.4, 0]} rotation={[sitting ? Math.PI / 2 : 0, 0, 0]}>
          <mesh position={[0, -0.2, 0]} castShadow><capsuleGeometry args={[0.075, 0.25, 4, 8]} /><meshStandardMaterial color={color} /></mesh>
        </group>
      </group>
      <mesh position={[side * 0.34, 1.12, 0]} rotation={[stride * -side, 0, side * 0.1]} castShadow>
        <capsuleGeometry args={[0.07, 0.48, 4, 8]} /><meshStandardMaterial color={color} />
      </mesh>
    </group>)}
  </group>
}

function Prop({ kind, color }: { kind: PrevisShapeKind; color: string }) {
  if (kind === 'table') return <group>
    <mesh position={[0, 0.85, 0]} castShadow><boxGeometry args={[1.8, 0.12, 1]} /><meshStandardMaterial color={color} /></mesh>
    {[-0.75, 0.75].flatMap((x) => [-0.35, 0.35].map((z) => <mesh key={`${x}:${z}`} position={[x, 0.4, z]} castShadow>
      <boxGeometry args={[0.08, 0.8, 0.08]} /><meshStandardMaterial color={color} />
    </mesh>))}
  </group>
  if (kind === 'chair') return <group>
    <mesh position={[0, 0.5, 0]} castShadow><boxGeometry args={[0.6, 0.12, 0.6]} /><meshStandardMaterial color={color} /></mesh>
    <mesh position={[0, 0.85, -0.26]} castShadow><boxGeometry args={[0.6, 0.65, 0.08]} /><meshStandardMaterial color={color} /></mesh>
    {[-0.23, 0.23].flatMap((x) => [-0.23, 0.23].map((z) => <mesh key={`${x}:${z}`} position={[x, 0.25, z]} castShadow>
      <boxGeometry args={[0.06, 0.5, 0.06]} /><meshStandardMaterial color={color} />
    </mesh>))}
  </group>
  if (kind === 'sphere') return <mesh position={[0, 0.5, 0]} castShadow>
    <sphereGeometry args={[0.5, 20, 16]} /><meshStandardMaterial color={color} />
  </mesh>
  if (kind === 'cylinder') return <mesh position={[0, 0.5, 0]} castShadow>
    <cylinderGeometry args={[0.5, 0.5, 1, 20]} /><meshStandardMaterial color={color} />
  </mesh>
  if (kind === 'cone') return <mesh position={[0, 0.5, 0]} castShadow>
    <coneGeometry args={[0.5, 1, 20]} /><meshStandardMaterial color={color} />
  </mesh>
  return <mesh position={[0, 0.4, 0]} castShadow><boxGeometry args={[0.8, 0.8, 0.8]} /><meshStandardMaterial color={color} /></mesh>
}

function CustomShape({ shape }: { shape: PrevisShapeDefinition }) {
  return <group>{shape.parts.map((part) => <group key={part.id} position={part.position} rotation={[0, part.rotationY ?? 0, 0]}>
    <group rotation={[0, 0, part.rotation]}>
      <group position={[0, -previsPrimitiveCenterY[part.kind] * part.scale[1], 0]} scale={part.scale}>
        <Prop kind={part.kind} color={part.color} />
      </group>
    </group>
  </group>)}</group>
}

function usePlaneDrag(
  groupRef: React.RefObject<Group | null>,
  enabled: boolean,
  onSelect: () => void,
  onDraggingChange: (dragging: boolean) => void,
  onMove: (position: Vector3) => void,
  resolvePosition: (position: Vector3) => Vector3 = (position) => position,
) {
  const drag = useRef<{ pointerId: number; plane: Plane; offset: ThreeVector3; origin: ThreeVector3; moved: boolean } | null>(null)
  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (!enabled || !groupRef.current || !isPointerCaptureTarget(event.target)) return
    event.stopPropagation()
    const origin = groupRef.current.position.clone()
    const plane = new Plane(new ThreeVector3(0, 1, 0), -origin.y)
    const hit = event.ray.intersectPlane(plane, new ThreeVector3())
    if (!hit) return
    drag.current = { pointerId: event.pointerId, plane, origin, offset: origin.clone().sub(hit), moved: false }
    event.target.setPointerCapture(event.pointerId)
    onSelect()
    onDraggingChange(true)
  }
  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    const current = drag.current
    const group = groupRef.current
    if (!current || !group || current.pointerId !== event.pointerId) return
    event.stopPropagation()
    const hit = event.ray.intersectPlane(current.plane, new ThreeVector3())
    if (!hit) return
    const position: Vector3 = [
      boundedCoordinate(hit.x + current.offset.x),
      current.origin.y,
      boundedCoordinate(hit.z + current.offset.z),
    ]
    group.position.set(...resolvePosition(position))
    current.moved ||= group.position.distanceTo(current.origin) > 0.03
  }
  const onPointerUp = (event: ThreeEvent<PointerEvent>) => {
    const current = drag.current
    const group = groupRef.current
    if (!current || !group || current.pointerId !== event.pointerId) return
    event.stopPropagation()
    if (current.moved) onMove([group.position.x, group.position.y, group.position.z])
    else onSelect()
    drag.current = null
    onDraggingChange(false)
    if (isPointerCaptureTarget(event.target) && event.target.hasPointerCapture(event.pointerId)) event.target.releasePointerCapture(event.pointerId)
  }
  const onPointerCancel = (event: ThreeEvent<PointerEvent>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return
    groupRef.current?.position.copy(drag.current.origin)
    drag.current = null
    onDraggingChange(false)
    if (isPointerCaptureTarget(event.target) && event.target.hasPointerCapture(event.pointerId)) event.target.releasePointerCapture(event.pointerId)
  }
  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel }
}

export const shapeDragType = 'application/x-storyboard-shape'

function EditableShapePart({
  part, selected, tool, disabled, onSelect, onChange, onDraggingChange,
}: {
  part: PrevisShapePart; selected: boolean; tool: PrevisTool; disabled: boolean
  onSelect: (id: string) => void; onChange: (id: string, patch: Partial<PrevisShapePart>) => void
  onDraggingChange: (dragging: boolean) => void
}) {
  const groupRef = useRef<Group>(null)
  const [object, setObject] = useState<Group | null>(null)
  const attachGroup = useCallback((group: Group | null) => {
    groupRef.current = group
    setObject(group)
  }, [])
  const changed = useRef(false)
  const dragging = useRef(false)
  const handlers = usePlaneDrag(
    groupRef, !disabled && tool === 'drag', () => onSelect(part.id), onDraggingChange,
    (position) => onChange(part.id, { position }),
  )
  return <>
    <group ref={attachGroup} name={`shape-part:${part.id}`} position={part.position} rotation={[0, part.rotationY ?? 0, 0]}
      onClick={(event) => { event.stopPropagation(); onSelect(part.id) }} {...handlers}>
      <group rotation={[0, 0, part.rotation]}>
        <group position={[0, -previsPrimitiveCenterY[part.kind] * part.scale[1], 0]} scale={part.scale}>
          <Prop kind={part.kind} color={part.color} />
        </group>
      </group>
      {selected && <ObjectLabel text={part.name} selected position={[0, Math.max(0.8, part.scale[1]), 0]} />}
    </group>
    {!disabled && selected && object && <TransformControls object={object} space="world"
      mode={tool === 'drag' ? 'translate' : 'rotate'} showX={tool === 'drag'} showY showZ={tool === 'drag'}
      onMouseDown={() => { changed.current = false; dragging.current = true; onDraggingChange(true) }}
      onObjectChange={() => { if (dragging.current) changed.current = true }}
      onMouseUp={() => {
        dragging.current = false
        onDraggingChange(false)
        if (!changed.current) return
        changed.current = false
        const position: Vector3 = [
          boundedCoordinate(object.position.x), boundedCoordinate(object.position.y), boundedCoordinate(object.position.z),
        ]
        const forward = new ThreeVector3(0, 0, 1).applyQuaternion(object.quaternion)
        const rotationY = Math.atan2(forward.x, forward.z)
        object.position.set(...position)
        object.rotation.set(0, rotationY, 0)
        onChange(part.id, { position, rotationY })
      }} />}
  </>
}

function ShapeBuilderStage({ parts, selectedId, tool, disabled, onSelect, onChange }: {
  parts: PrevisShapePart[]; selectedId: string; tool: PrevisTool; disabled: boolean
  onSelect: (id: string) => void; onChange: (id: string, patch: Partial<PrevisShapePart>) => void
}) {
  const [dragging, setDragging] = useState(false)
  return <>
    <color attach="background" args={['#15171e']} />
    <ambientLight intensity={1.4} />
    <directionalLight position={[6, 10, 4]} intensity={2} />
    <gridHelper args={[24, 24, '#69604e', '#3e4350']} />
    {parts.map((part) => <EditableShapePart key={part.id} part={part} selected={part.id === selectedId}
      tool={tool} disabled={disabled} onSelect={onSelect} onChange={onChange} onDraggingChange={setDragging} />)}
    <OrbitControls enabled={!dragging} makeDefault minDistance={1} maxDistance={80} target={[0, 0.5, 0]} />
  </>
}

export function ShapeBuilderWorld({ onAdd, onError, ...props }: Parameters<typeof ShapeBuilderStage>[0] & {
  onAdd: (kind: PrevisShapeKind, position: Vector3) => void
  onError: (message: string) => void
}) {
  const root = useRef<(() => RootState) | null>(null)
  return <div className="shape-builder-canvas"
    onDragOver={(event) => {
      if (props.disabled || !event.dataTransfer.types.includes(shapeDragType)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }}
    onDrop={(event) => {
      if (props.disabled || !event.dataTransfer.types.includes(shapeDragType)) return
      event.preventDefault()
      const kind = previsShapeKinds.find((item) => item === event.dataTransfer.getData(shapeDragType))
      if (!kind) { onError('Choose a supported shape from the shapes toolbar.'); return }
      const state = root.current?.()
      if (!state) { onError('Wait for the 3D viewport to load before adding a shape.'); return }
      const rect = state.gl.domElement.getBoundingClientRect()
      const ray = new Raycaster()
      ray.setFromCamera(new Vector2(
        (event.clientX - rect.left) / rect.width * 2 - 1,
        -(event.clientY - rect.top) / rect.height * 2 + 1,
      ), state.camera)
      const point = ray.ray.intersectPlane(new Plane(new ThreeVector3(0, 1, 0), 0), new ThreeVector3())
      if (!point) { onError('Drop the shape on the ground grid.'); return }
      onAdd(kind, [boundedCoordinate(point.x), 0, boundedCoordinate(point.z)])
    }}>
    <PreviewBoundary><Canvas frameloop="demand" dpr={[1, 1.5]}
      camera={{ position: [7, 5, 9], fov: 45, near: 0.1, far: 300 }}
      onCreated={(state) => { root.current = state.get }}
      fallback={<p className="previs-error" role="alert">WebGL is unavailable. Enable hardware acceleration or try another browser.</p>}>
      <ShapeBuilderStage {...props} />
    </Canvas></PreviewBoundary>
  </div>
}

function Actor({
  actor, time, editing, selected, tool, onSelect, onMove, onDraggingChange,
}: {
  actor: PrevisActor; time: number; editing: boolean; selected: boolean; tool: PrevisTool
  onSelect: (id: string) => void; onMove: (id: string, frame: ActorFrame) => void; onDraggingChange: (dragging: boolean) => void
}) {
  const groupRef = useRef<Group>(null)
  const [transformObject, setTransformObject] = useState<Group | null>(null)
  const attachGroup = useCallback((group: Group | null) => {
    groupRef.current = group
    setTransformObject(group)
  }, [])
  const frame = sampleActor(actor.keyframes, time)
  const isCast = actor.kind === 'cast'
  const transformChanged = useRef(false)
  const centerY = actor.kind === 'cast' || actor.kind === 'custom' ? 0 : previsPrimitiveCenterY[actor.kind]
  const centerOffset = centerY * actor.scale[1]
  const dragHandlers = usePlaneDrag(
    groupRef, editing && tool === 'drag', () => onSelect(actor.id), onDraggingChange,
    (position) => onMove(actor.id, {
      ...frame, position: [position[0], position[1] - centerOffset, position[2]],
    }),
  )
  const content = <group
    ref={attachGroup}
    position={[frame.position[0], frame.position[1] + centerOffset, frame.position[2]]}
    rotation={[0, frame.rotation, 0]}
    onClick={editing ? (event) => { event.stopPropagation(); onSelect(actor.id) } : undefined}
    {...(editing ? dragHandlers : {})}
  >
    {actor.kind === 'cast'
      ? <group scale={actor.scale}><Mannequin color={actor.color} pose={frame.pose} time={time} /></group>
      : actor.kind === 'custom'
        ? actor.customShape && <group scale={actor.scale}><CustomShape shape={actor.customShape} /></group>
        : <group position={[0, -centerOffset, 0]} scale={actor.scale}><Prop kind={actor.kind} color={actor.color} /></group>}
    {editing && <ObjectLabel text={actor.name} selected={selected} position={[0, isCast ? 2.15 * actor.scale[1] : Math.max(1.2, actor.scale[1] + 0.3), 0]} />}
  </group>
  const showRotation = tool === 'select' && !isCast
  const showTranslation = tool === 'drag'
  return <>
    {content}
    {editing && selected && transformObject && (showTranslation || showRotation) && <TransformControls
      object={transformObject}
      space="world"
      mode={showRotation ? 'rotate' : 'translate'}
      showX={showTranslation}
      showY={showTranslation || showRotation}
      showZ={showTranslation}
      onMouseDown={() => { transformChanged.current = false }}
      onObjectChange={() => { transformChanged.current = true }}
      onMouseUp={() => {
        if (!transformChanged.current) return
        transformChanged.current = false
        const group = groupRef.current
        if (group) onMove(actor.id, {
          ...frame,
          position: [group.position.x, group.position.y - centerOffset, group.position.z],
          rotation: group.rotation.y,
        })
      }}
    />}
    {editing && actor.keyframes.length > 1 && <Line points={actor.keyframes.map((keyframe) => keyframe.position)} color={actor.color} dashed dashSize={0.25} gapSize={0.15} lineWidth={1} />}
  </>
}

function CameraMarker({
  camera, frame, target, selected, tool, aimNodes, onSnapChange, onSelect, onMove, onDraggingChange,
}: {
  camera: CameraTrack; frame: CameraFrame; target: boolean; selected: boolean
  tool: PrevisTool; aimNodes: AimNode[]; onSnapChange: (id: string | null) => void
  onSelect: (id: string) => void; onMove: (cameraId: string, frame: CameraFrame, target: boolean) => void; onDraggingChange: (dragging: boolean) => void
}) {
  const groupRef = useRef<Group>(null)
  const [transformObject, setTransformObject] = useState<Group | null>(null)
  const attachGroup = useCallback((group: Group | null) => {
    groupRef.current = group
    setTransformObject(group)
  }, [])
  const viewCamera = useThree((state) => state.camera)
  const size = useThree((state) => state.size)
  const transformChanged = useRef(false)
  const transformDragging = useRef(false)
  const id = `${target ? 'target' : 'camera'}:${camera.id}`
  const resolvePosition = (position: Vector3): Vector3 => {
    if (!target || !aimNodes.length) return position
    const projected: ProjectedAimNode[] = aimNodes
      .filter((node) => Math.hypot(...node.position.map((value, axis) => value - frame.position[axis])) > 0.001)
      .map((node) => {
        const point = new ThreeVector3(...node.position).project(viewCamera)
        return { ...node, screen: [point.x * size.width / 2, point.y * size.height / 2], depth: point.z }
      })
    const point = new ThreeVector3(...position).project(viewCamera)
    const node = nearestAimNode(projected, [point.x * size.width / 2, point.y * size.height / 2])
    onSnapChange(node?.id ?? null)
    return node?.position ?? position
  }
  const draggingChanged = (dragging: boolean) => {
    onDraggingChange(dragging)
    if (!dragging) onSnapChange(null)
  }
  const commitPosition = () => {
    const group = groupRef.current
    if (!group) return
    const position: Vector3 = [group.position.x, group.position.y, group.position.z]
    onMove(camera.id, { ...frame, ...(target ? { target: position } : { position }) }, target)
  }
  const forward = new ThreeVector3(
    frame.target[0] - frame.position[0],
    frame.target[1] - frame.position[1],
    frame.target[2] - frame.position[2],
  ).normalize()
  const orientation = new Quaternion().setFromUnitVectors(new ThreeVector3(0, 0, 1), forward)
  const dragHandlers = usePlaneDrag(
    groupRef, tool === 'drag', () => onSelect(id), draggingChanged,
    (position) => onMove(camera.id, { ...frame, ...(target ? { target: position } : { position }) }, target),
    resolvePosition,
  )
  const content = <group
    ref={attachGroup}
    name={id}
    position={target ? frame.target : frame.position}
    onClick={(event) => { event.stopPropagation(); onSelect(id) }}
    {...(tool === 'drag' ? dragHandlers : {})}
  >
    {target ? <>
      <mesh><sphereGeometry args={[0.34, 16, 12]} /><meshBasicMaterial color="#79a8bd" /></mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}><ringGeometry args={[0.43, 0.52, 24]} /><meshBasicMaterial color="#79a8bd" side={2} /></mesh>
    </> : <group quaternion={orientation}>
      <mesh><boxGeometry args={[0.58, 0.38, 0.42]} /><meshStandardMaterial color="#dbb878" /></mesh>
      <mesh position={[0, 0, 0.3]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.16, 0.16, 0.22, 16]} /><meshStandardMaterial color="#f0c867" />
      </mesh>
      <mesh position={[0, 0.26, 0]}><boxGeometry args={[0.22, 0.16, 0.25]} /><meshStandardMaterial color="#dbb878" /></mesh>
    </group>}
    <ObjectLabel text={target ? `${camera.name} · aim point` : camera.name} selected={selected} position={[0, 0.55, 0]} />
  </group>
  return <>
    {content}
    {selected && tool === 'drag' && transformObject && <TransformControls
      object={transformObject} mode="translate" space="world"
      onMouseDown={() => {
        transformChanged.current = false; transformDragging.current = true; draggingChanged(true)
      }}
      onObjectChange={() => {
        if (!transformDragging.current || !groupRef.current) return
        transformChanged.current = true
        const group = groupRef.current
        group.position.set(...resolvePosition([group.position.x, group.position.y, group.position.z]))
      }}
      onMouseUp={() => {
        transformDragging.current = false
        draggingChanged(false)
        if (transformChanged.current) { transformChanged.current = false; commitPosition() }
      }}
    />}
  </>
}

function CameraPath({ camera, duration, active }: { camera: CameraTrack; duration: number; active: boolean }) {
  const path = useMemo(() => {
    const samples = 48
    return Array.from({ length: samples + 1 }, (_, index) => {
      const frame = sampleCamera(camera.keyframes, duration * index / samples)
      return new ThreeVector3(frame.position[0], frame.position[1] + 0.08, frame.position[2])
    })
  }, [camera.keyframes, duration])
  const arrowIndex = Math.round(path.length * 0.7)
  const arrowPosition = path[arrowIndex]
  const arrowDirection = path[Math.min(arrowIndex + 1, path.length - 1)].clone().sub(path[Math.max(arrowIndex - 1, 0)]).normalize()
  const arrowRotation = new Quaternion().setFromUnitVectors(new ThreeVector3(0, 1, 0), arrowDirection)
  return <>
    {camera.keyframes.length > 1 && <>
      <Line points={path} color={active ? '#f0c867' : '#707887'} lineWidth={active ? 3 : 1.5} />
      {camera.keyframes.map((frame, index) => <mesh key={`${camera.id}:${frame.time}`} position={[frame.position[0], frame.position[1] + 0.08, frame.position[2]]}>
        <sphereGeometry args={[index === 0 || index === camera.keyframes.length - 1 ? 0.13 : 0.09, 12, 8]} />
        <meshBasicMaterial color={index === 0 ? '#81b99d' : index === camera.keyframes.length - 1 ? '#d68f85' : active ? '#f0c867' : '#a1a5ad'} />
      </mesh>)}
      {arrowDirection.lengthSq() > 0.0001 && <mesh position={arrowPosition} quaternion={arrowRotation}>
        <coneGeometry args={[0.15, 0.42, 8]} /><meshBasicMaterial color={active ? '#f0c867' : '#a1a5ad'} />
      </mesh>}
      <ObjectLabel text="START" selected={active} position={[path[0].x, path[0].y + 0.3, path[0].z]} />
      <ObjectLabel text="END" selected={active} position={[path[path.length - 1].x, path[path.length - 1].y + 0.3, path[path.length - 1].z]} />
    </>}
  </>
}

function ShotCamera({ camera, aspect, time }: { camera: CameraTrack; aspect: number; time: number }) {
  const cameraRef = useRef<ThreePerspectiveCamera>(null)
  const invalidate = useThree((state) => state.invalidate)
  const frame = sampleCamera(camera.keyframes, time)
  useEffect(() => {
    cameraRef.current?.lookAt(...frame.target)
    invalidate()
  }, [frame.target, invalidate])
  return <PerspectiveCamera ref={cameraRef} makeDefault position={frame.position} fov={previewFov(frame.focalLength, aspect)} near={0.1} far={300} />
}

function Stage({
  document, time, editing, selectedId, activeCameraId, previewCameraId, tool, showCameras, onSelect, onMoveActor, onMoveCamera,
}: {
  document: PrevisDocument; time: number; editing: boolean; selectedId: string; activeCameraId: string; previewCameraId?: string; tool: PrevisTool; showCameras: boolean
  onSelect: (id: string) => void; onMoveActor: (id: string, frame: ActorFrame) => void; onMoveCamera: (cameraId: string, frame: CameraFrame, target: boolean) => void
}) {
  const [dragging, setDragging] = useState(false)
  const [snappedNodeId, setSnappedNodeId] = useState<string | null>(null)
  const aimNodes = editing && showCameras && tool === 'drag'
    ? actorAimNodes(document.actors, time) : []
  const activeCamera = document.cameras.find((item) => item.id === (previewCameraId ?? activeCameraId)) ?? document.cameras[0]
  return <>
    <color attach="background" args={['#15171e']} />
    <ambientLight intensity={1.4} />
    <directionalLight position={[6, 10, 4]} intensity={2} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[24, 24]} /><meshStandardMaterial color="#282c36" /></mesh>
    <mesh position={[0, 1.5, -7]}><boxGeometry args={[20, 3, 0.12]} /><meshStandardMaterial color="#343946" /></mesh>
    {editing && <gridHelper args={[24, 24, '#69604e', '#3e4350']} position={[0, 0.015, 0]} />}
    {document.actors.map((actor) => <Actor key={actor.id} actor={actor} time={time} editing={editing}
      selected={selectedId === actor.id} tool={tool} onSelect={onSelect} onMove={onMoveActor} onDraggingChange={setDragging} />)}
    {editing && showCameras ? <>
      {document.cameras.map((camera) => {
        const frame = sampleCamera(camera.keyframes, time)
        const color = camera.id === activeCameraId ? '#dbb878' : '#777b86'
        return <group key={camera.id}>
          <CameraPath camera={camera} duration={document.duration} active={camera.id === activeCameraId} />
          <CameraMarker camera={camera} frame={frame} target={false} selected={selectedId === `camera:${camera.id}`} tool={tool} aimNodes={[]} onSnapChange={setSnappedNodeId} onSelect={onSelect} onMove={onMoveCamera} onDraggingChange={setDragging} />
          <CameraMarker camera={camera} frame={frame} target selected={selectedId === `target:${camera.id}`} tool={tool} aimNodes={aimNodes} onSnapChange={setSnappedNodeId} onSelect={onSelect} onMove={onMoveCamera} onDraggingChange={setDragging} />
          <Line points={[frame.position, frame.target]} color={color} lineWidth={1} />
        </group>
      })}
      {selectedId === `target:${activeCameraId}` && aimNodes.map((node) => <group key={node.id} position={node.position}>
        <mesh name={`aim-node:${node.id}`} renderOrder={10} raycast={() => undefined}>
          <sphereGeometry args={[node.id === snappedNodeId ? 0.12 : 0.075, 12, 8]} />
          <meshBasicMaterial color={node.id === snappedNodeId ? '#dbb878' : '#79a8bd'} depthTest={false} depthWrite={false} />
        </mesh>
        {node.id === snappedNodeId && <ObjectLabel text={node.label} selected position={[0, 0.3, 0]} />}
      </group>)}
      <OrbitControls enabled={!dragging} makeDefault minDistance={2} maxDistance={50} maxPolarAngle={Math.PI / 2.02} target={[0, 1, 0]} />
    </> : editing
      ? <OrbitControls enabled={!dragging} makeDefault minDistance={2} maxDistance={50} maxPolarAngle={Math.PI / 2.02} target={[0, 1, 0]} />
      : <ShotCamera camera={activeCamera} aspect={document.aspect} time={time} />}
  </>
}

export function World({ onCanvasReady, ...props }: Omit<Parameters<typeof Stage>[0], 'editing' | 'showCameras'> & {
  editing?: boolean; onCanvasReady?: (canvas: HTMLCanvasElement) => void; showCameras?: boolean
}) {
  const { showCameras = true } = props
  return <PreviewBoundary><Canvas
    frameloop={
      // A fresh frame lets MediaRecorder emit start before playback begins.
      onCanvasReady ? 'always' : 'demand'
    }
    dpr={onCanvasReady ? 1 : [1, 1.5]}
    camera={{ position: [9, 8, 12], fov: 45, near: 0.1, far: 300 }}
    gl={{ preserveDrawingBuffer: Boolean(onCanvasReady) }}
    onCreated={({ gl }) => onCanvasReady?.(gl.domElement)}
    fallback={<p className="previs-error" role="alert">WebGL is unavailable. Enable hardware acceleration or try another browser.</p>}
  >
    <Stage {...props} showCameras={showCameras} editing={props.editing ?? true} />
  </Canvas></PreviewBoundary>
}
