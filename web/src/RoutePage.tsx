import { Download, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { elevationProfile, type ProfileSample } from '../../shared/geo.ts'
import type { RouteDetail } from '../../shared/types.ts'
import { api } from './api.ts'
import { ElevationProfile } from './ElevationProfile.tsx'
import { formatDate, formatDistance, formatHeight, formatNumber } from './format.ts'
import { MapView, type MapLine } from './MapView.tsx'
import { useUser } from './session.tsx'
import { Stat } from './Stat.tsx'

export function RoutePage() {
  const { id } = useParams()
  // The key gives every route a fresh page, so nothing of the previous one lingers.
  return <RouteView key={id} id={id!} />
}

function RouteView({ id }: { id: string }) {
  const { units } = useUser()
  const navigate = useNavigate()
  const [route, setRoute] = useState<RouteDetail>()
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [cursor, setCursor] = useState<ProfileSample | null>(null)

  useEffect(() => {
    api.route(id).then(setRoute, (e: Error) => setError(e.message))
  }, [id])

  const segments = route?.segments
  const bbox = route?.bbox
  const lines = useMemo<MapLine[]>(() => (segments && bbox ? [{ id, segments, bbox }] : []), [id, segments, bbox])
  const profile = useMemo(() => (segments ? elevationProfile(segments) : []), [segments])

  if (!route) {
    return (
      <main className="center">
        <p className={error ? 'error-text' : 'muted'}>{error || 'Loading…'}</p>
        {error && <Link className="button" to="/routes">Back to my routes</Link>}
      </main>
    )
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      const updated = await api.updateRoute(id, {
        name: String(form.get('name')),
        description: String(form.get('description')),
      })
      setRoute({ ...route, ...updated })
      setEditing(false)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const remove = async () => {
    try {
      await api.deleteRoute(id)
      navigate('/routes', { replace: true })
    } catch (e) {
      setError((e as Error).message)
      setConfirming(false)
    }
  }

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="crumbs"><Link to="/routes">Routes</Link> / Detail</div>
          <h1>{route.name}</h1>
        </div>
        <div className="actions">
          {confirming ? (
            <>
              <span>Delete this route for good?</span>
              <button className="button" onClick={() => setConfirming(false)}>Keep it</button>
              <button className="button danger" onClick={remove}>Delete</button>
            </>
          ) : (
            <>
              <button className="button" onClick={() => setConfirming(true)}><Trash2 size={16} /> Delete</button>
              <button className="button" onClick={() => setEditing(true)}><Pencil size={16} /> Edit details</button>
              <a className="button primary" href={api.gpxUrl(id)} download><Download size={16} /> Export GPX</a>
            </>
          )}
        </div>
      </div>

      <div className="stats">
        <Stat label="Distance" value={formatDistance(route.distanceM, units)} />
        <Stat label="Climb" value={formatHeight(route.ascentM, units)} accent />
        <Stat label="Descent" value={formatHeight(route.descentM, units)} />
        <Stat label="Highest point" value={formatHeight(route.maxEleM, units)} />
      </div>

      <div className="split">
        <div className="map-column">
          <MapView lines={lines} waypoints={route.waypoints} cursor={cursor && [cursor.lon, cursor.lat]} />
          {profile.length > 1 && <ElevationProfile samples={profile} units={units} onHover={setCursor} />}
        </div>
        <aside className="panel">
          {error && <p className="notice bad" role="alert">{error}</p>}
          {editing ? (
            <form className="card details-form" onSubmit={save}>
              <label>Name<input name="name" defaultValue={route.name} required maxLength={200} /></label>
              <label>Notes<textarea name="description" defaultValue={route.description} rows={6} maxLength={5000} /></label>
              <div className="card-actions">
                <button type="button" className="button small" onClick={() => setEditing(false)}>Cancel</button>
                <button className="button small primary">Save</button>
              </div>
            </form>
          ) : (
            <section className="card about">
              <h2>About this route</h2>
              <p className={route.description ? 'notes' : 'muted'}>{route.description || 'No notes yet.'}</p>
              <dl>
                <dt>Imported</dt><dd>{formatDate(route.createdAt)}</dd>
                <dt>From file</dt><dd>{route.sourceFilename}</dd>
                <dt>Track points</dt><dd>{formatNumber(route.pointCount)}</dd>
              </dl>
            </section>
          )}
          {route.waypoints.length > 0 && (
            <>
              <div className="panel-head"><h2>Waypoints</h2><span>{route.waypoints.length}</span></div>
              <ul className="waypoints card">
                {route.waypoints.map((w, i) => (
                  <li key={i}>
                    <strong>{w.name}</strong>
                    {w.description && <p>{w.description}</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </main>
  )
}
