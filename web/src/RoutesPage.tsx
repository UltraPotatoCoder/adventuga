import { Download, Upload } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import type { ImportResult, RouteSummary } from '../../shared/types.ts'
import { api } from './api.ts'
import { formatDistance, formatHeight, formatNumber } from './format.ts'
import { MapView, type MapLine } from './MapView.tsx'
import { useUser } from './session.tsx'
import { Stat } from './Stat.tsx'

export function RoutesPage() {
  const { units } = useUser()
  const navigate = useNavigate()
  const [routes, setRoutes] = useState<RouteSummary[]>()
  const [error, setError] = useState('')
  const [report, setReport] = useState<ImportResult>()
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const load = useCallback(() => api.routes().then(setRoutes, (e: Error) => setError(e.message)), [])
  useEffect(() => void load(), [load])

  const importFiles = async (files: File[]) => {
    if (files.length === 0 || busy) return
    setBusy(true)
    setError('')
    setReport(undefined)
    try {
      setReport(await api.importRoutes(files))
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    void importFiles([...event.dataTransfer.files])
  }

  const lines = useMemo<MapLine[]>(
    () => (routes ?? []).map((r, i) => ({ id: r.id, segments: r.preview, bbox: r.bbox, label: String(i + 1) })),
    [routes],
  )
  const total = (key: 'distanceM' | 'ascentM') => (routes ?? []).reduce((sum, r) => sum + (r[key] ?? 0), 0)

  return (
    <main
      className="page"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={drop}
    >
      <div className="page-head">
        <div>
          <div className="crumbs">Library</div>
          <h1>My routes</h1>
        </div>
        <div className="actions">
          <input
            ref={picker}
            type="file"
            accept=".gpx,application/gpx+xml"
            multiple
            hidden
            onChange={(e) => {
              void importFiles([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          <button className="button primary" disabled={busy} onClick={() => picker.current!.click()}>
            <Upload size={16} /> {busy ? 'Importing…' : 'Import GPX'}
          </button>
        </div>
      </div>

      <div className="stats">
        <Stat label="Routes" value={formatNumber(routes?.length ?? 0)} />
        <Stat label="Total distance" value={formatDistance(total('distanceM'), units)} />
        <Stat label="Total climb" value={formatHeight(total('ascentM'), units)} accent />
      </div>

      <div className="split">
        <MapView lines={lines} activeId={hovered} onHover={setHovered} onSelect={(id) => navigate(`/routes/${id}`)} />
        <aside className="panel">
          {error && <p className="notice bad" role="alert">{error}</p>}
          {report && report.imported.length > 0 && (
            <p className="notice" role="status">
              Imported {report.imported.length} {report.imported.length === 1 ? 'route' : 'routes'}.
            </p>
          )}
          {report?.failed.map((f, i) => (
            <p key={i} className="notice bad" role="alert"><strong>{f.filename}</strong>: {f.reason}.</p>
          ))}
          <div className="panel-head">
            <h2>Routes</h2>
            {routes && <span>{routes.length}</span>}
          </div>
          {routes?.length === 0 && (
            <div className="empty">
              <h3>No routes yet</h3>
              <p>Drop GPX files anywhere on this page, or choose them from your device. A file with several tracks becomes several routes.</p>
              <button className="button" disabled={busy} onClick={() => picker.current!.click()}>Choose files</button>
            </div>
          )}
          <ol className="route-list">
            {routes?.map((route, i) => (
              <li
                key={route.id}
                className={hovered === route.id ? 'card route-card active' : 'card route-card'}
                onMouseEnter={() => setHovered(route.id)}
                onMouseLeave={() => setHovered(null)}
              >
                <span className="number">{i + 1}</span>
                <div className="route-body">
                  <h3><Link to={`/routes/${route.id}`}>{route.name}</Link></h3>
                  <p className="mono">
                    {formatDistance(route.distanceM, units)}
                    {route.ascentM !== null && <> · ↑{formatHeight(route.ascentM, units)} / ↓{formatHeight(route.descentM, units)}</>}
                  </p>
                  <div className="card-actions">
                    <a className="button small" href={api.gpxUrl(route.id)} download><Download size={14} /> Export GPX</a>
                    <Link className="button small primary" to={`/routes/${route.id}`}>Open →</Link>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </div>
      {dragging && <div className="drop-overlay">Drop your GPX files to import them</div>}
    </main>
  )
}
