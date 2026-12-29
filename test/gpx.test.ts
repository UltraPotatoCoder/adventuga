import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildGpx, GpxError, parseGpx } from '../server/gpx.ts'

const pt = (lat: number, lon: number, inner = '') => `<trkpt lat="${lat}" lon="${lon}">${inner}</trkpt>`
const gpx = (body: string) => `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`

test('reads tracks, routes and waypoints, and gives waypoints to the nearest track', () => {
  const tracks = parseGpx(
    gpx(`
      <wpt lat="50" lon="10"><name>Camp &amp; fire</name><sym>Campground</sym></wpt>
      <trk><name>Day 1</name><trkseg>${pt(40, 0, '<ele>12.5</ele><time>2026-05-01T08:00:00Z</time>')}${pt(41, 0)}</trkseg></trk>
      <rte><rtept lat="50" lon="10"/><rtept lat="51" lon="10"/></rte>`),
    'alps.gpx',
  )
  assert.equal(tracks.length, 2)
  assert.equal(tracks[0]!.name, 'Day 1')
  assert.deepEqual(tracks[0]!.segments[0]![0], [0, 40, 12.5, Date.parse('2026-05-01T08:00:00Z')])
  assert.equal(tracks[1]!.name, 'alps (2)')
  assert.equal(tracks[1]!.waypoints[0]!.name, 'Camp & fire')
})

test('an exported track reads back the same', () => {
  const original = parseGpx(
    gpx(`<wpt lat="1" lon="2"><name>A &lt;b&gt;</name></wpt><trk><name>Größe &amp; "x"</name>
      <trkseg>${pt(1, 2, '<ele>3</ele>')}${pt(1.123456, 2.1)}</trkseg><trkseg>${pt(3, 4)}${pt(3, 5)}</trkseg></trk>`),
    'x.gpx',
  )
  assert.deepEqual(parseGpx(buildGpx(original), 'y.gpx'), original)
})

test('skips broken points', () => {
  const [track] = parseGpx(gpx(`<trk><trkseg>${pt(1, 1)}${pt(95, 1)}<trkpt lat="x" lon="1"/>${pt(2, 1)}</trkseg></trk>`), 'a.gpx')
  assert.equal(track!.segments[0]!.length, 2)
  assert.equal(track!.name, 'a')
})

for (const [label, content] of [
  ['plain text', 'hello'],
  ['other XML', '<kml></kml>'],
  ['truncated XML', '<gpx><trk><trkseg>'],
  ['a file without tracks', gpx('<wpt lat="1" lon="1"/>')],
  ['a DTD', '<!DOCTYPE gpx [<!ENTITY a "aaaa">]>' + gpx('')],
] as const) {
  test(`refuses ${label}`, () => assert.throws(() => parseGpx(content, 'f.gpx'), GpxError))
}
