import { Banner, FilledButton } from '@neo4j-ndl/react'

interface HydrationErrorOverlayProps {
  error: Error
  onRetry: () => void
}

export function HydrationErrorOverlay({ error, onRetry }: HydrationErrorOverlayProps) {
  return (
    <div className="hydration-error-overlay" role="alert">
      <div className="hydration-error-panel">
        <Banner variant="danger" isAlert hasIcon>
          <Banner.Header>Unable to prepare the graph</Banner.Header>
          <Banner.Description>{error.message}</Banner.Description>
        </Banner>
        <FilledButton onClick={onRetry}>Retry database setup</FilledButton>
      </div>
    </div>
  )
}
