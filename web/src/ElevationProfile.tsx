import { useId, useMemo, useState, type PointerEvent } from 'react'
import type { ProfileSample } from '../../shared/geo.ts'
import type { Units } from '../../shared/types.ts'
import { formatDistance, formatHeight } from './format.ts'

const WIDTH = 1000
const HEIGHT = 120

interface Props {
  samples: ProfileSample[]
  units: Units
  onHover: (sample: ProfileSample | null) => void
}

export function ElevationProfile({ samples, units, onHover }: Props) {
  const gradient = useId()
  const [hover, setHover] = useState<ProfileSample | null>(null)

  const shape = useMemo(() => {
    const start = samples[0]!.distanceM
    const length = samples.at(-1)!.distanceM - start || 1
    const heights = samples.map((s) => s.eleM)
    const min = Math.min(...heights)
    const max = Math.max(...heights)
    // At least 100 m of range, so that a flat ride does not look like the Alps.
    const range = Math.max(max - min, 100)
    const x = (s: ProfileSample) => ((s.distanceM - start) / length) * WIDTH
    const y = (s: ProfileSample) => HEIGHT - 6 - ((s.eleM - min) / range) * (HEIGHT - 16)
    const line = samples.map((s, i) => `${i ? 'L' : 'M'}${x(s).toFixed(1)} ${y(s).toFixed(1)}`).join('')
    return { start, length, min, max, x, line }
  }, [samples])

  const move = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const target = shape.start + ((event.clientX - box.left) / box.width) * shape.length
    let nearest = samples[0]!
    for (const sample of samples) {
      if (Math.abs(sample.distanceM - target) < Math.abs(nearest.distanceM - target)) nearest = sample
    }
    setHover(nearest)
    onHover(nearest)
  }
  const leave = () => {
    setHover(null)
    onHover(null)
  }

  return (
    <section className="profile">
      <div className="profile-head">
        <span>Elevation</span>
        <span>
          {hover
            ? `${formatHeight(hover.eleM, units)} at ${formatDistance(hover.distanceM, units)}`
            : `${formatHeight(shape.min, units)} to ${formatHeight(shape.max, units)}`}
        </span>
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" onPointerMove={move} onPointerLeave={leave} role="img" aria-label="Elevation profile">
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#22683a" stopOpacity="0.35" />
            <stop offset="1" stopColor="#22683a" stopOpacity="0.05" />
          </linearGradient>
        </defs>
        <path d={`${shape.line}L${WIDTH} ${HEIGHT}L0 ${HEIGHT}Z`} fill={`url(#${gradient})`} />
        <path d={shape.line} fill="none" stroke="#22683a" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {hover && (
          <line x1={shape.x(hover)} x2={shape.x(hover)} y1="0" y2={HEIGHT} stroke="#a8462c" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
    </section>
  )
}
