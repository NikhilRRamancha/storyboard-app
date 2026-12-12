import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Line, OrbitControls, PerspectiveCamera, TransformControls } from '@react-three/drei'
import { CanvasTexture, Group, type PerspectiveCamera as ThreePerspectiveCamera } from 'three'
import {
  previewFov, sampleActor, sampleCamera,
  type ActorFrame, type CameraFrame, type PrevisActor, type PrevisDocument, type Vector3,
} from '../../../shared/previs'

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
  const stride = pose === 'walk' ? Math.sin(time * 8) * 0.6 : 0
  const sitting = pose === 'sit'
  return <group position={[0, sitting ? -0.45 : 0, 0]}>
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

function Prop({ kind, color }: { kind: PrevisActor['kind']; color: string }) {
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
  return <mesh position={[0, 0.4, 0]} castShadow><boxGeometry args={[0.8, 0.8, 0.8]} /><meshStandardMaterial color={color} /></mesh>
}

function Actor({
  actor, time, editing, selected, mode, onSelect, onMove,
}: {
  actor: PrevisActor; time: number; editing: boolean; selected: boolean; mode: 'translate' | 'rotate'
  onSelect: (id: string) => void; onMove: (id: string, frame: ActorFrame) => void
}) {
  const groupRef = useRef<Group>(null)
  const frame = sampleActor(actor.keyframes, time)
  const content = <group
    ref={groupRef}
    position={frame.position}
    rotation={[0, frame.rotation, 0]}
    onClick={editing ? (event) => { event.stopPropagation(); onSelect(actor.id) } : undefined}
  >
    {actor.kind === 'cast' ? <Mannequin color={actor.color} pose={frame.pose} time={time} /> : <Prop kind={actor.kind} color={actor.color} />}
    {editing && <ObjectLabel text={actor.name} selected={selected} position={[0, actor.kind === 'cast' ? 2.15 : 1.2, 0]} />}
  </group>
  return <>
    {editing && selected ? <TransformControls
      mode={mode}
      showX={mode === 'translate'}
      showY
      showZ={mode === 'translate'}
      onMouseUp={() => {
        const group = groupRef.current
        if (group) onMove(actor.id, { ...frame, position: [group.position.x, group.position.y, group.position.z], rotation: group.rotation.y })
      }}
    >{content}</TransformControls> : content}
    {editing && actor.keyframes.length > 1 && <Line points={actor.keyframes.map((keyframe) => keyframe.position)} color={actor.color} dashed dashSize={0.25} gapSize={0.15} lineWidth={1} />}
  </>
}

function CameraMarker({
  frame, target, selected, onSelect, onMove,
}: {
  frame: CameraFrame; target: boolean; selected: boolean
  onSelect: (id: string) => void; onMove: (frame: CameraFrame) => void
}) {
  const groupRef = useRef<Group>(null)
  const id = target ? 'camera-target' : 'camera'
  const content = <group ref={groupRef} position={target ? frame.target : frame.position} onClick={(event) => { event.stopPropagation(); onSelect(id) }}>
    <mesh><sphereGeometry args={[target ? 0.12 : 0.22, 12, 8]} /><meshBasicMaterial color={target ? '#79a8bd' : '#dbb878'} /></mesh>
    <ObjectLabel text={target ? 'Look at' : 'Camera'} selected={selected} position={[0, 0.4, 0]} />
  </group>
  return selected ? <TransformControls mode="translate" onMouseUp={() => {
    const group = groupRef.current
    if (!group) return
    const position: Vector3 = [group.position.x, group.position.y, group.position.z]
    onMove({ ...frame, ...(target ? { target: position } : { position }) })
  }}>{content}</TransformControls> : content
}

function ShotCamera({ document, time }: { document: PrevisDocument; time: number }) {
  const cameraRef = useRef<ThreePerspectiveCamera>(null)
  const invalidate = useThree((state) => state.invalidate)
  const frame = sampleCamera(document.camera, time)
  useEffect(() => {
    cameraRef.current?.lookAt(...frame.target)
    invalidate()
  }, [frame.target, invalidate])
  return <PerspectiveCamera ref={cameraRef} makeDefault position={frame.position} fov={previewFov(frame.focalLength, document.aspect)} near={0.1} far={300} />
}

function Stage({
  document, time, editing, selectedId, mode, onSelect, onMoveActor, onMoveCamera,
}: {
  document: PrevisDocument; time: number; editing: boolean; selectedId: string; mode: 'translate' | 'rotate'
  onSelect: (id: string) => void; onMoveActor: (id: string, frame: ActorFrame) => void; onMoveCamera: (frame: CameraFrame) => void
}) {
  const camera = sampleCamera(document.camera, time)
  return <>
    <color attach="background" args={['#15171e']} />
    <ambientLight intensity={1.4} />
    <directionalLight position={[6, 10, 4]} intensity={2} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[24, 24]} /><meshStandardMaterial color="#282c36" /></mesh>
    <mesh position={[0, 1.5, -7]}><boxGeometry args={[20, 3, 0.12]} /><meshStandardMaterial color="#343946" /></mesh>
    {editing && <gridHelper args={[24, 24, '#69604e', '#3e4350']} position={[0, 0.015, 0]} />}
    {document.actors.map((actor) => <Actor key={actor.id} actor={actor} time={time} editing={editing}
      selected={selectedId === actor.id} mode={mode} onSelect={onSelect} onMove={onMoveActor} />)}
    {editing ? <>
      <CameraMarker frame={camera} target={false} selected={selectedId === 'camera'} onSelect={onSelect} onMove={onMoveCamera} />
      <CameraMarker frame={camera} target selected={selectedId === 'camera-target'} onSelect={onSelect} onMove={onMoveCamera} />
      <Line points={[camera.position, camera.target]} color="#dbb878" lineWidth={1} />
      {document.camera.length > 1 && <Line points={document.camera.map((frame) => frame.position)} color="#dbb878" dashed dashSize={0.3} gapSize={0.15} />}
      <OrbitControls makeDefault minDistance={2} maxDistance={50} maxPolarAngle={Math.PI / 2.02} target={[0, 1, 0]} />
    </> : <ShotCamera document={document} time={time} />}
  </>
}

export function World({ onCanvasReady, ...props }: Omit<Parameters<typeof Stage>[0], 'editing'> & {
  editing?: boolean; onCanvasReady?: (canvas: HTMLCanvasElement) => void
}) {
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
    <Stage {...props} editing={props.editing ?? true} />
  </Canvas></PreviewBoundary>
}
