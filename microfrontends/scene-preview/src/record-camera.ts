import { maxPrevisVideoBytes } from '../../../shared/previs'

export function chooseMp4MimeType(supports: (mime: string) => boolean) {
  const mime = ['video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4'].find(supports)
  if (!mime) throw new Error('This browser cannot record MP4. Use a current Chrome, Edge, or Safari with MP4 recording support.')
  return mime
}

export function recordingDimensions(aspect: number) {
  const height = Math.min(720, 1280 / aspect)
  return { width: 2 * Math.floor(height * aspect / 2), height: 2 * Math.floor(height / 2) }
}

export async function recordCamera(canvas: HTMLCanvasElement, options: {
  signal: AbortSignal; duration: number; finished: () => boolean; onStart: () => void
}): Promise<Blob> {
  if (document.visibilityState !== 'visible') throw new Error('Keep the preview tab visible while recording an MP4.')
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) throw new Error('Camera recording is unavailable in this browser.')
  const mimeType = chooseMp4MimeType((mime) => MediaRecorder.isTypeSupported(mime))
  if (options.signal.aborted) throw new DOMException('Export cancelled.', 'AbortError')
  await new Promise<void>((resolve, reject) => {
    let handle = requestAnimationFrame(() => { handle = requestAnimationFrame(() => { cleanup(); resolve() }) })
    const abort = () => { cleanup(); reject(new DOMException('Export cancelled.', 'AbortError')) }
    const visibility = () => { if (document.visibilityState !== 'visible') { cleanup(); reject(new Error('Keep the preview visible while preparing an MP4.')) } }
    const timeout = setTimeout(() => { cleanup(); reject(new Error('The camera viewport did not render in time.')) }, 5000)
    const cleanup = () => {
      cancelAnimationFrame(handle); clearTimeout(timeout)
      options.signal.removeEventListener('abort', abort); document.removeEventListener('visibilitychange', visibility)
    }
    options.signal.addEventListener('abort', abort, { once: true })
    document.addEventListener('visibilitychange', visibility)
  })
  const stream = canvas.captureStream(24)
  let recorder: MediaRecorder
  try { recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2500000 }) }
  catch (error) { stream.getTracks().forEach((track) => track.stop()); throw error }
  return new Promise((resolve, reject) => {
    const chunks: Blob[] = []
    let bytes = 0
    let completed = false
    let settled = false
    const cleanup = () => {
      clearInterval(poll); clearTimeout(timeout)
      document.removeEventListener('visibilitychange', visibility)
      canvas.removeEventListener('webglcontextlost', contextLost)
      options.signal.removeEventListener('abort', abort)
      stream.getTracks().forEach((track) => track.stop())
    }
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      if (recorder.state !== 'inactive') recorder.stop()
      cleanup(); reject(error)
    }
    const abort = () => fail(new DOMException('Export cancelled.', 'AbortError'))
    const visibility = () => { if (document.visibilityState !== 'visible') fail(new Error('Recording stopped because the preview tab became hidden. No partial video was saved.')) }
    const contextLost = () => fail(new Error('The 3D graphics context was lost. No incomplete MP4 was saved.'))
    const poll = setInterval(() => {
      if (!settled && options.finished() && recorder.state !== 'inactive') { completed = true; recorder.stop() }
    }, 50)
    const timeout = setTimeout(() => fail(new Error('Camera playback did not finish. No partial MP4 was saved.')), options.duration * 1000 + 15000)
    recorder.ondataavailable = (event) => {
      bytes += event.data.size
      if (bytes > maxPrevisVideoBytes) { fail(new Error('MP4 export exceeds 250 MB. Shorten the scene before exporting.')); return }
      if (event.data.size) chunks.push(event.data)
    }
    recorder.onstart = options.onStart
    recorder.onerror = () => fail(new Error('The browser could not encode the camera view as MP4.'))
    recorder.onstop = () => {
      if (settled) return
      settled = true; cleanup()
      if (!completed || bytes === 0) reject(new Error('The camera recording is incomplete. No MP4 was saved.'))
      else resolve(new Blob(chunks, { type: 'video/mp4' }))
    }
    document.addEventListener('visibilitychange', visibility)
    canvas.addEventListener('webglcontextlost', contextLost)
    options.signal.addEventListener('abort', abort, { once: true })
    try { recorder.start(1000) } catch (error) { fail(error instanceof Error ? error : new Error('MP4 recording could not start.')) }
  })
}
