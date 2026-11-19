import { Box, Flex, ProgressBar, Typography } from '@neo4j-ndl/react'
import { ShareOutlineIcon } from '@neo4j-ndl/react/icons'

interface LoadingOverlayProps {
  stage: string
  pct: number
}

export function LoadingOverlay({ stage, pct }: LoadingOverlayProps) {
  const clampedPct = Math.max(0, Math.min(100, pct))

  return (
    <div className="loading-overlay" role="status" aria-live="polite">
      <Flex alignItems="center" gap="24" className="loading-panel">
        <Box className="loading-brand-mark" padding="16" borderRadius="xl">
          <ShareOutlineIcon aria-hidden="true" />
        </Box>
        <Flex alignItems="center" gap="8">
          <Typography variant="label" className="loading-eyebrow">
            CARD KNOWLEDGE GRAPH
          </Typography>
          <Typography as="h1" variant="title-1">
            Connecting resistance.
          </Typography>
          <Typography variant="body-medium" className="loading-description">
            Preparing the AMR knowledge graph for you.
          </Typography>
        </Flex>
        <ProgressBar heading={stage} value={Math.round(clampedPct)} size="large" />
        <Typography variant="code" className="loading-percentage">
          {clampedPct.toFixed(1)}%
        </Typography>
      </Flex>
    </div>
  )
}

export default LoadingOverlay
