import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef, useState } from 'react'
import type { Bbox } from '../../shared/geo.ts'
import type { Waypoint } from '../../shared/types.ts'
import { useSession, useUser } from './session.tsx'

setWorkerUrl(workerUrl)

export interface MapLine {
  id: string
  segments: (readonly [number, number, ...unknown[]])[][]
  bbox: Bbox
  /** Shown in a round badge halfway along the line. */
  label?: string
}

interface Props {
  lines: MapLine[]
  waypoints?: Waypoint[]
  activeId?: string | null
  cursor?: readonly [number, number] | null
  onHover?: (id: string | null) => void
  onSelect?: (id: string) => void
}

const IBERIA: [number, number, number, number] = [-9.8, 35.8, 3.5, 43.9]
const TERRAIN_CREDIT =
  '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a>'

/** Keeps routes usable on a plain background when the map provider is down. */
const PLAIN_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef0e2' } }],
}

async function loadStyle(url: string): Promise<{ style: StyleSpecification; failed: boolean }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error(String(response.status))
    return { style: (await response.json()) as StyleSpecification, failed: false }
  } catch {
    return { style: PLAIN_STYLE, failed: true }
  }
}

function addLayers(map: MapLibreMap, terrainTilesUrl: string) {
  map.addSource('terrain', {
    type: 'raster-dem',
    tiles: [terrainTilesUrl],
    encoding: 'terrarium',
    tileSize: 256,
    maxzoom: 13,
    attribution: TERRAIN_CREDIT,
  })
  // Shading goes below water, roads and labels so that they stay readable.
  const layers = map.getStyle().layers
  const above = layers.find((l) => l.id === 'waterway_tunnel' || l.id.startsWith('waterway') || l.id === 'water')
  map.addLayer(
    {
      id: 'terrain-shading',
      type: 'hillshade',
      source: 'terrain',
      paint: {
        'hillshade-exaggeration': 0.4,
        'hillshade-shadow-color': '#5b6b45',
        'hillshade-highlight-color': '#fffdf2',
        'hillshade-accent-color': '#7d8f5c',
      },
    },
    above?.id,
  )

  map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  const active = ['==', ['get', 'active'], true] as const
  map.addLayer({
    id: 'route-casing',
    type: 'line',
    source: 'routes',
    layout: { ...round, 'line-sort-key': ['case', active as any, 1, 0] },
    paint: { 'line-color': '#fbf7ec', 'line-width': ['case', active as any, 9, 5], 'line-opacity': 0.9 },
  })
  map.addLayer({
    id: 'route-line',
    type: 'line',
    source: 'routes',
    layout: { ...round, 'line-sort-key': ['case', active as any, 1, 0] },
    paint: { 'line-color': ['case', active as any, '#22683a', '#a8462c'], 'line-width': ['case', active as any, 5, 3] },
  })
  // A wide invisible line makes routes easy to hit with a finger.
  map.addLayer({
    id: 'route-hit',
    type: 'line',
    source: 'routes',
    paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 18 },
  })
}

function boundsOf(lines: MapLine[]): LngLatBounds {
  const bounds = new LngLatBounds()
  for (const { bbox } of lines) bounds.extend([bbox[0], bbox[1]]).extend([bbox[2], bbox[3]])
  return bounds
}

function element(className: string, text = ''): HTMLElement {
  const node = document.createElement('div')
  node.className = className
  node.textContent = text
  return node
}

export function MapView({ lines, waypoints, activeId, cursor, onHover, onSelect }: Props) {
  const { config } = useSession()
  const { units } = useUser()
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibreMap>()
  const [styleFailed, setStyleFailed] = useState(false)
  const [unsupported, setUnsupported] = useState(false)
  const handlers = useRef({ onHover, onSelect })
  useEffect(() => {
    handlers.current = { onHover, onSelect }
  })

  useEffect(() => {
    let cancelled = false
    let instance: MapLibreMap | undefined
    void loadStyle(config.mapStyleUrl).then(({ style, failed }) => {
      if (cancelled) return
      setStyleFailed(failed)
      try {
        instance = new MapLibreMap({ container: container.current!, style, bounds: IBERIA, attributionControl: { compact: true } })
      } catch {
        // MapLibre needs WebGL, which some browsers have switched off.
        setUnsupported(true)
        return
      }
      const created = instance
      created.addControl(new NavigationControl({ visualizePitch: true }), 'top-right')
      created.on('load', () => {
        addLayers(created, config.terrainTilesUrl)
        created.on('mousemove', 'route-hit', (e) => {
          created.getCanvas().style.cursor = 'pointer'
          handlers.current.onHover?.(String(e.features?.[0]?.properties.id))
        })
        created.on('mouseleave', 'route-hit', () => {
          created.getCanvas().style.cursor = ''
          handlers.current.onHover?.(null)
        })
        created.on('click', 'route-hit', (e) => handlers.current.onSelect?.(String(e.features?.[0]?.properties.id)))
        setMap(created)
      })
    })
    return () => {
      cancelled = true
      instance?.remove()
      setMap(undefined)
    }
  }, [config])

  useEffect(() => {
    if (!map) return
    const scale = new ScaleControl({ unit: units === 'mi' ? 'imperial' : 'metric' })
    map.addControl(scale, 'bottom-left')
    return () => {
      // The map may already be gone when both effects clean up together.
      if (map.hasControl(scale)) map.removeControl(scale)
    }
  }, [map, units])

  useEffect(() => {
    map?.getSource<GeoJSONSource>('routes')?.setData({
      type: 'FeatureCollection',
      features: lines.map((line) => ({
        type: 'Feature',
        properties: { id: line.id, active: line.id === activeId },
        geometry: {
          type: 'MultiLineString',
          coordinates: line.segments.map((segment) => segment.map(([lon, lat]) => [lon, lat])),
        },
      })),
    })
  }, [map, lines, activeId])

  useEffect(() => {
    if (!map || lines.length === 0) return
    map.fitBounds(boundsOf(lines), { padding: 50, maxZoom: 15, duration: 0 })
  }, [map, lines])

  useEffect(() => {
    if (!map) return
    const markers = lines.flatMap((line) => {
      const longest = line.segments.reduce((a, b) => (b.length > a.length ? b : a), [])
      const middle = longest[Math.floor(longest.length / 2)]
      if (!line.label || !middle) return []
      const badge = element('route-badge', line.label)
      badge.addEventListener('click', () => handlers.current.onSelect?.(line.id))
      return [new Marker({ element: badge }).setLngLat([middle[0], middle[1]]).addTo(map)]
    })
    return () => markers.forEach((marker) => marker.remove())
  }, [map, lines])

  useEffect(() => {
    if (!map || !waypoints) return
    const markers = waypoints.map((waypoint) => {
      const content = element('waypoint-popup')
      content.append(element('waypoint-name', waypoint.name))
      if (waypoint.description) content.append(element('', waypoint.description))
      return new Marker({ element: element('waypoint-dot') })
        .setLngLat([waypoint.lon, waypoint.lat])
        .setPopup(new Popup({ offset: 12 }).setDOMContent(content))
        .addTo(map)
    })
    return () => markers.forEach((marker) => marker.remove())
  }, [map, waypoints])

  const [cursorLon, cursorLat] = cursor ?? []
  useEffect(() => {
    if (!map || cursorLon === undefined || cursorLat === undefined) return
    const marker = new Marker({ element: element('cursor-dot') }).setLngLat([cursorLon, cursorLat]).addTo(map)
    return () => {
      marker.remove()
    }
  }, [map, cursorLon, cursorLat])

  return (
    <div className="map">
      <div ref={container} className="map-canvas" />
      {styleFailed && <div className="map-notice">The background map could not be loaded. Your routes are still shown.</div>}
      {unsupported && <div className="map-notice">This browser cannot show the map because WebGL is switched off.</div>}
    </div>
  )
}
