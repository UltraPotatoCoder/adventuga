import type { Units } from '../../shared/types.ts'

export const toDistance = (m: number, units: Units) => (units === 'mi' ? m / 1609.344 : m / 1000)
export const toHeight = (m: number, units: Units) => (units === 'mi' ? m / 0.3048 : m)
export const heightUnit = (units: Units) => (units === 'mi' ? 'ft' : 'm')

const oneDecimal = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })

export const formatNumber = (n: number) => whole.format(n)
export const formatDistance = (m: number, units: Units) => `${oneDecimal.format(toDistance(m, units))} ${units}`
export const formatHeight = (m: number | null, units: Units) =>
  m === null ? '–' : `${whole.format(toHeight(m, units))} ${heightUnit(units)}`
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
