import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildPreview, computeStats, elevationProfile, haversineM, simplify, type Segment } from '../shared/geo.ts'

test('one degree of latitude is about 111.2 km', () => {
  assert.ok(Math.abs(haversineM([0, 0], [0, 1]) - 111195) < 10)
})

test('the gap between segments adds no distance', () => {
  const a: Segment = [[0, 0, null, null], [0, 1, null, null]]
  const b: Segment = [[0, 5, null, null], [0, 6, null, null]]
  assert.ok(Math.abs(computeStats([a, b]).distanceM - 2 * haversineM([0, 0], [0, 1])) < 1)
})

test('climb ignores GPS wobble but counts real hills', () => {
  const segment: Segment = [100, 102, 99, 101, 150, 148, 120].map((ele, i) => [0, i / 1000, ele, null])
  const stats = computeStats([segment])
  assert.equal(stats.ascentM, 50)
  assert.equal(stats.descentM, 30)
  assert.equal(stats.minEleM, 99)
})

test('a track without elevation has no climb rather than zero', () => {
  assert.equal(computeStats([[[0, 0, null, null], [0, 1, null, null]]]).ascentM, null)
})

test('simplify drops points on a straight line and keeps corners', () => {
  assert.deepEqual(simplify([[0, 0], [0, 0.5], [0, 1], [1, 1]], 25), [[0, 0], [0, 1], [1, 1]])
})

test('previews and profiles of huge tracks stay small and keep both ends', () => {
  const segment: Segment = Array.from({ length: 100_000 }, (_, i) => [i / 1e5, Math.sin(i / 500) / 100, i % 50, null])
  const preview = buildPreview([segment])[0]!
  assert.ok(preview.length <= 4002)
  assert.deepEqual(preview[0], [0, 0])
  const profile = elevationProfile([segment], 500)
  assert.equal(profile.length, 500)
  assert.equal(profile[0]!.distanceM, 0)
})
