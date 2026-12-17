import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { DepthTexture, HalfFloatType, PerspectiveCamera, UnsignedIntType, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { previewBlurParameters, type CameraFrame } from '../../../shared/previs'

const lensBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 300 },
    focusDistance: { value: 8 },
    blurScale: { value: 0 },
    aspect: { value: 1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float cameraNear;
    uniform float cameraFar;
    uniform float focusDistance;
    uniform float blurScale;
    uniform float aspect;
    varying vec2 vUv;

    float viewDistance(vec2 uv) {
      return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cameraNear, cameraFar);
    }

    float blurRadius(float distance) {
      return min(0.035, blurScale * abs(distance - focusDistance) / distance);
    }

    void main() {
      float distance = viewDistance(vUv);
      float radius = blurRadius(distance);
      vec4 color = texture2D(tDiffuse, vUv);
      float total = 1.0;
      if (radius > 0.00001) {
        for (int i = 0; i < 48; i++) {
          float angle = float(i) * 2.39996323;
          float diskRadius = sqrt((float(i) + 0.5) / 48.0);
          vec2 offset = vec2(cos(angle), sin(angle) * aspect) * diskRadius * radius;
          vec2 uv = clamp(vUv + offset, vec2(0.0), vec2(1.0));
          float sampleDistance = viewDistance(uv);
          // Keep sharp foreground subjects from bleeding into blurred backgrounds.
          float weight = sampleDistance < distance && blurRadius(sampleDistance) < radius * 0.5 ? 0.0 : 1.0;
          color += texture2D(tDiffuse, uv) * weight;
          total += weight;
        }
      }
      gl_FragColor = vec4(color.rgb / total, 1.0);
    }
  `,
}

export function CameraDepthOfField({ frame, onFirstFrame }: {
  frame: CameraFrame; onFirstFrame?: (canvas: HTMLCanvasElement) => void
}) {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const size = useThree((state) => state.size)
  const dpr = useThree((state) => state.viewport.dpr)
  const invalidate = useThree((state) => state.invalidate)
  const pipeline = useRef<{ composer: EffectComposer; render: RenderPass; blur: ShaderPass } | null>(null)
  const notifiedCanvas = useRef<HTMLCanvasElement | null>(null)

  useLayoutEffect(() => {
    const target = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      depthTexture: new DepthTexture(1, 1, UnsignedIntType),
      samples: Math.min(4, gl.capabilities.maxSamples),
    })
    const composer = new EffectComposer(gl, target)
    const render = new RenderPass(scene, new PerspectiveCamera())
    const blur = new ShaderPass(lensBlurShader)
    const output = new OutputPass()
    composer.addPass(render)
    composer.addPass(blur)
    composer.addPass(output)
    pipeline.current = { composer, render, blur }
    invalidate()
    return () => {
      pipeline.current = null
      blur.dispose()
      output.dispose()
      composer.dispose()
    }
  }, [gl, scene, invalidate])

  useLayoutEffect(() => {
    pipeline.current?.composer.setPixelRatio(dpr)
    pipeline.current?.composer.setSize(size.width, size.height)
    invalidate()
  }, [dpr, size.width, size.height, invalidate])

  useFrame(({ camera }, delta) => {
    const current = pipeline.current
    if (!current) return
    if (!(camera instanceof PerspectiveCamera)) throw new Error('Camera depth of field requires a perspective camera.')
    const { focusDistance, blurScale } = previewBlurParameters(frame)
    current.render.camera = camera
    current.blur.uniforms.tDepth.value = current.composer.readBuffer.depthTexture
    current.blur.uniforms.cameraNear.value = camera.near
    current.blur.uniforms.cameraFar.value = camera.far
    current.blur.uniforms.focusDistance.value = focusDistance
    current.blur.uniforms.blurScale.value = blurScale
    current.blur.uniforms.aspect.value = size.width / size.height
    current.composer.render(delta)
    if (onFirstFrame && notifiedCanvas.current !== gl.domElement) {
      notifiedCanvas.current = gl.domElement
      onFirstFrame(gl.domElement)
    }
  }, 1)

  return null
}
