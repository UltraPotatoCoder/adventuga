import type { Bbox, LonLat, Segment } from './geo.ts'

export type Units = 'km' | 'mi'

export interface User {
  id: string
  email: string
  name: string
  units: Units
}

export interface AppConfig {
  mapStyleUrl: string
  terrainTilesUrl: string
  signupsOpen: boolean
}

export interface Waypoint {
  lon: number
  lat: number
  ele: number | null
  name: string
  description: string
  symbol: string
}

export interface RouteSummary {
  id: string
  name: string
  description: string
  distanceM: number
  ascentM: number | null
  descentM: number | null
  minEleM: number | null
  maxEleM: number | null
  pointCount: number
  bbox: Bbox
  preview: LonLat[][]
  waypointCount: number
  sourceFilename: string
  createdAt: string
}

export interface RouteDetail extends RouteSummary {
  segments: Segment[]
  waypoints: Waypoint[]
}

export interface ImportResult {
  imported: RouteSummary[]
  failed: { filename: string; reason: string }[]
}
