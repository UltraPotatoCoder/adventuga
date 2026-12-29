import { XMLParser } from 'fast-xml-parser'
import { haversineM, type Segment, type TrackPoint } from '../shared/geo.ts'
import type { Waypoint } from '../shared/types.ts'

export class GpxError extends Error {}

export interface ParsedTrack {
  name: string
  description: string
  segments: Segment[]
  waypoints: Waypoint[]
}

export const MAX_TRACKS = 200
export const MAX_POINTS = 500_000

const LISTS = new Set(['gpx.wpt', 'gpx.trk', 'gpx.rte', 'gpx.trk.trkseg', 'gpx.trk.trkseg.trkpt', 'gpx.rte.rtept'])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (_name, path) => LISTS.has(String(path)),
})

type Node = Record<string, any>

export function parseGpx(xml: string, filename: string): ParsedTrack[] {
  // GPX never needs a DTD, and DTDs are how XML files smuggle in expanding or external entities.
  if (/<!(DOCTYPE|ENTITY)/i.test(xml)) throw new GpxError('This file contains a document type definition, which is not allowed')

  let root: Node
  try {
    root = parser.parse(xml.replace(/^\uFEFF/, ''), true)
  } catch {
    throw new GpxError('This is not a readable GPX file')
  }
  const gpx = root.gpx
  if (!gpx || typeof gpx !== 'object') throw new GpxError('This is not a GPX file')

  const fallbackName = filename.replace(/\.gpx$/i, '').trim().slice(0, 200) || 'Imported track'
  const tracks: ParsedTrack[] = []

  for (const trk of list(gpx.trk)) {
    const segments = list(trk.trkseg).map((s) => points(s.trkpt)).filter((s) => s.length >= 2)
    if (segments.length > 0) tracks.push(track(trk, segments))
  }
  for (const rte of list(gpx.rte)) {
    const segment = points(rte.rtept)
    if (segment.length >= 2) tracks.push(track(rte, [segment]))
  }

  if (tracks.length === 0) throw new GpxError('There is no track or route in this file')
  if (tracks.length > MAX_TRACKS) throw new GpxError(`This file has more than ${MAX_TRACKS} tracks`)
  const total = tracks.reduce((sum, t) => sum + t.segments.reduce((n, s) => n + s.length, 0), 0)
  if (total > MAX_POINTS) throw new GpxError(`This file has more than ${MAX_POINTS.toLocaleString('en')} points`)

  tracks.forEach((t, i) => {
    if (!t.name) t.name = tracks.length === 1 ? fallbackName : `${fallbackName} (${i + 1})`
  })
  for (const waypoint of list(gpx.wpt).map(toWaypoint)) {
    if (waypoint) nearestTrack(tracks, waypoint).waypoints.push(waypoint)
  }
  return tracks
}

function track(node: Node, segments: Segment[]): ParsedTrack {
  return { name: text(node.name, 200), description: text(node.desc ?? node.cmt, 5000), segments, waypoints: [] }
}

function list(value: unknown): Node[] {
  return Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : []
}

function text(value: any, max: number): string {
  const raw = value && typeof value === 'object' ? value['#text'] : value
  // PostgreSQL cannot store NUL characters.
  return raw === undefined || raw === null ? '' : String(raw).replaceAll('\0', '').trim().slice(0, max)
}

function number(value: unknown): number | null {
  if (value === undefined || value === null || String(value).trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function position(node: Node): [number, number] | null {
  const lon = number(node['@lon'])
  const lat = number(node['@lat'])
  if (lon === null || lat === null || Math.abs(lon) > 180 || Math.abs(lat) > 90) return null
  return [lon, lat]
}

function points(value: unknown): Segment {
  const result: Segment = []
  for (const node of list(value)) {
    const at = position(node)
    if (!at) continue
    const time = node.time ? Date.parse(text(node.time, 40)) : NaN
    result.push([at[0], at[1], number(node.ele), Number.isFinite(time) ? time : null] satisfies TrackPoint)
  }
  return result
}

function toWaypoint(node: Node): Waypoint | null {
  const at = position(node)
  if (!at) return null
  return {
    lon: at[0],
    lat: at[1],
    ele: number(node.ele),
    name: text(node.name, 200) || 'Waypoint',
    description: text(node.desc ?? node.cmt, 2000),
    symbol: text(node.sym, 100),
  }
}

/** A GPX file lists waypoints beside its tracks, so each one goes to the track it is closest to. */
function nearestTrack(tracks: ParsedTrack[], waypoint: Waypoint): ParsedTrack {
  if (tracks.length === 1) return tracks[0]!
  let best = tracks[0]!
  let bestDistance = Infinity
  for (const candidate of tracks) {
    for (const segment of candidate.segments) {
      const stride = Math.max(1, Math.floor(segment.length / 200))
      for (let i = 0; i < segment.length; i += stride) {
        const distance = haversineM([waypoint.lon, waypoint.lat], segment[i]!)
        if (distance < bestDistance) {
          bestDistance = distance
          best = candidate
        }
      }
    }
  }
  return best
}

export function buildGpx(tracks: ParsedTrack[]): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Adventuga" xmlns="http://www.topografix.com/GPX/1/1">',
  ]
  for (const w of tracks.flatMap((t) => t.waypoints)) {
    out.push(`  <wpt lat="${w.lat}" lon="${w.lon}">`)
    if (w.ele !== null) out.push(`    <ele>${w.ele}</ele>`)
    out.push(`    <name>${escapeXml(w.name)}</name>`)
    if (w.description) out.push(`    <desc>${escapeXml(w.description)}</desc>`)
    if (w.symbol) out.push(`    <sym>${escapeXml(w.symbol)}</sym>`)
    out.push('  </wpt>')
  }
  for (const t of tracks) {
    out.push('  <trk>', `    <name>${escapeXml(t.name)}</name>`)
    if (t.description) out.push(`    <desc>${escapeXml(t.description)}</desc>`)
    for (const segment of t.segments) {
      out.push('    <trkseg>')
      for (const [lon, lat, ele, time] of segment) {
        const inner =
          (ele === null ? '' : `<ele>${ele}</ele>`) + (time === null ? '' : `<time>${new Date(time).toISOString()}</time>`)
        out.push(`      <trkpt lat="${lat}" lon="${lon}">${inner}</trkpt>`)
      }
      out.push('    </trkseg>')
    }
    out.push('  </trk>')
  }
  out.push('</gpx>', '')
  return out.join('\n')
}

function escapeXml(value: string): string {
  return value
    // Control characters are not valid in XML 1.0, even when escaped.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}
