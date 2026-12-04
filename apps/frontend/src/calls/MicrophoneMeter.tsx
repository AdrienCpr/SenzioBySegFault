import { useId, useLayoutEffect, useState } from 'preact/hooks'

export function MicrophoneMeter({ stream, context }: {
  stream: MediaStream | null
  context: AudioContext | null
}) {
  const labelId = useId()
  const hintId = useId()
  const [level, setLevel] = useState<number | null>(null)

  useLayoutEffect(() => {
    setLevel(null)
    if (!stream || !context) return

    let source: MediaStreamAudioSourceNode
    let analyser: AnalyserNode
    try {
      analyser = context.createAnalyser()
      analyser.fftSize = 1024
      source = context.createMediaStreamSource(stream)
      source.connect(analyser)
    } catch {
      return
    }

    const samples = new Float32Array(analyser.fftSize)
    function measure() {
      if (context?.state !== 'running') {
        setLevel(null)
        return
      }

      analyser.getFloatTimeDomainData(samples)
      const meanSquare = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
      const decibels = 10 * Math.log10(meanSquare)
      // Une échelle de -60 à 0 dBFS rend les voix faibles visibles.
      setLevel(Math.round(100 * Math.min(1, Math.max(0, (decibels + 60) / 60))))
    }

    measure()
    const interval = window.setInterval(measure, 50)
    return () => {
      window.clearInterval(interval)
      source.disconnect()
    }
  }, [stream, context])

  const hint = !stream ? 'Active le micro pour tester le signal.' :
    level === null ? 'Mesure du signal indisponible.' : 'Parle pour voir le niveau réagir.'

  return <div class="call-mic-meter">
    <div><strong id={labelId}>Niveau du microphone</strong><small id={hintId}>{hint}</small></div>
    <meter min={0} max={100} value={stream ? level ?? 0 : 0} aria-labelledby={labelId} aria-describedby={hintId} />
  </div>
}
