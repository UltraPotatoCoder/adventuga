/** [longitude, latitude, elevation in metres, unix time in ms]. */
export type TrackPoint = [lon: number, lat: number, ele: number | null, time: number | null]
export type Segment = TrackPoint[]
export type LonLat = [lon: number, lat: number]
export type Bbox = [west: number, south: number, east: number, north: number]

export interface TrackStats {
  distanceM: number
  ascentM: number | null
  descentM: number | null
  minEleM: number | null
  maxEleM: number | null
  pointCount: number
  bbox: Bbox
}

export interface ProfileSample {
  distanceM: number
  eleM: number
  lon: number
  lat: number
}

const EARTH_RADIUS_M = 6371008.8
const RAD = Math.PI / 180

/** GPS height wobbles by a few metres, so smaller changes than this are not counted as climbing. */
const CLIMB_THRESHOLD_M = 5

export function haversineM(a: readonly [number, number, ...unknown[]], b: readonly [number, number, ...unknown[]]): number {
  const dLat = (b[1] - a[1]) * RAD
  const dLon = (b[0] - a[0]) * RAD
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function computeStats(segments: Segment[]): TrackStats {
  let distanceM = 0
  let ascent = 0
  let descent = 0
  let minEle = Infinity
  let maxEle = -Infinity
  let pointCount = 0
  const bbox: Bbox = [Infinity, Infinity, -Infinity, -Infinity]

  for (const segment of segments) {
    let previous: TrackPoint | undefined
    let reference: number | null = null
    for (const point of segment) {
      pointCount++
      const [lon, lat, ele] = point
      bbox[0] = Math.min(bbox[0], lon)
      bbox[1] = Math.min(bbox[1], lat)
      bbox[2] = Math.max(bbox[2], lon)
      bbox[3] = Math.max(bbox[3], lat)
      // The gap between two segments was not ridden on this track, so it adds no distance.
      if (previous) distanceM += haversineM(previous, point)
      previous = point
      if (ele === null) continue
      minEle = Math.min(minEle, ele)
      maxEle = Math.max(maxEle, ele)
      if (reference === null) {
        reference = ele
      } else if (ele - reference >= CLIMB_THRESHOLD_M) {
        ascent += ele - reference
        reference = ele
      } else if (reference - ele >= CLIMB_THRESHOLD_M) {
        descent += reference - ele
        reference = ele
      }
    }
  }

  const hasEle = minEle !== Infinity
  return {
    distanceM,
    ascentM: hasEle ? ascent : null,
    descentM: hasEle ? descent : null,
    minEleM: hasEle ? minEle : null,
    maxEleM: hasEle ? maxEle : null,
    pointCount,
    bbox,
  }
}

/** Douglas-Peucker line simplification. Keeps the first and last point. */
export function simplify(points: LonLat[], toleranceM: number): LonLat[] {
  if (points.length <= 2) return points
  const kx = EARTH_RADIUS_M * RAD * Math.cos(points[0]![1] * RAD)
  const ky = EARTH_RADIUS_M * RAD
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]

  while (stack.length > 0) {
    const [first, last] = stack.pop()!
    const ax = points[first]![0] * kx
    const ay = points[first]![1] * ky
    const dx = points[last]![0] * kx - ax
    const dy = points[last]![1] * ky - ay
    const lengthSq = dx * dx + dy * dy
    let worst = 0
    let worstIndex = -1
    for (let i = first + 1; i < last; i++) {
      const px = points[i]![0] * kx - ax
      const py = points[i]![1] * ky - ay
      const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSq))
      const distance = Math.hypot(px - t * dx, py - t * dy)
      if (distance > worst) {
        worst = distance
        worstIndex = i
      }
    }
    if (worstIndex > 0 && worst > toleranceM) {
      keep[worstIndex] = 1
      stack.push([first, worstIndex], [worstIndex, last])
    }
  }
  return points.filter((_, i) => keep[i] === 1)
}

/** A light version of a track for overview maps, where full detail is invisible. */
export function buildPreview(segments: Segment[], maxPointsPerSegment = 4000): LonLat[][] {
  return segments.map((segment) => {
    const stride = Math.max(1, Math.ceil(segment.length / maxPointsPerSegment))
    const thinned: LonLat[] = []
    segment.forEach((p, i) => {
      if (i % stride === 0 || i === segment.length - 1) thinned.push([round5(p[0]), round5(p[1])])
    })
    return simplify(thinned, 25)
  })
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5

/** Evenly spaced elevation samples along the track, for drawing the profile. */
export function elevationProfile(segments: Segment[], samples = 500): ProfileSample[] {
  const all: ProfileSample[] = []
  let distanceM = 0
  for (const segment of segments) {
    let previous: TrackPoint | undefined
    for (const point of segment) {
      if (previous) distanceM += haversineM(previous, point)
      previous = point
      if (point[2] !== null) all.push({ distanceM, eleM: point[2], lon: point[0], lat: point[1] })
    }
  }
  if (all.length <= samples) return all

  const result: ProfileSample[] = []
  const first = all[0]!.distanceM
  const step = (all.at(-1)!.distanceM - first) / (samples - 1)
  let i = 0
  for (let n = 0; n < samples; n++) {
    const target = first + n * step
    while (i < all.length - 1 && all[i]!.distanceM < target) i++
    result.push(all[i]!)
  }
  return result
}
