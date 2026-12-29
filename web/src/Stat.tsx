export function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className={accent ? 'stat-value accent' : 'stat-value'}>{value}</div>
    </div>
  )
}
