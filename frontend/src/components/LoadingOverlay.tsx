import { ProgressBar } from '@neo4j-ndl/react'

interface LoadingOverlayProps {
  stage: string
  pct: number
}

export function LoadingOverlay({ stage, pct }: LoadingOverlayProps) {
  const clampedPct = Math.max(0, Math.min(100, pct))

  return (
    <div className="loading-overlay" role="status" aria-live="polite">
      <div className="loading-panel">
        <p className="loading-eyebrow">CARD knowledge graph</p>
        <h1>AMR Graph Explorer</h1>
        <ProgressBar heading={stage} value={Math.round(clampedPct)} size="large" />
        <p className="loading-percentage">{clampedPct.toFixed(1)}%</p>
      </div>
    </div>
  )
}

export default LoadingOverlay
