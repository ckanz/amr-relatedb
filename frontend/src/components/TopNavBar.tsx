import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  Banner,
  Box,
  Flex,
  IconButton,
  ReadOnlyTag,
  StatusIndicator,
  Tabs,
  TextInput,
  Typography,
} from '@neo4j-ndl/react'
import {
  MagnifyingGlassOutlineIcon,
  MoonOutlineIcon,
  ShareOutlineIcon,
  SunOutlineIcon,
} from '@neo4j-ndl/react/icons'
import { type ActiveQuery } from '../queryPresets'
import { type AppTheme } from '../theme'

const SEARCH_DEBOUNCE_MS = 350

export type { AppTheme }
export type ViewMode = 'canvas' | 'atlas'

export interface TopNavBarProps {
  disabled: boolean
  elapsedMs: number | null
  isQuerying: boolean
  queryError: string | null
  noResults: boolean
  theme: AppTheme
  viewMode: ViewMode
  onQueryChange: (query: ActiveQuery) => void
  onThemeChange: (theme: AppTheme) => void
  onViewModeChange: (viewMode: ViewMode) => void
  onDismissQueryError: () => void
  /** Set false to keep the Atlas implementation available without exposing its tab. */
  showViewSwitcher?: boolean
}

export function TopNavBar({
  disabled,
  elapsedMs,
  isQuerying,
  queryError,
  noResults,
  theme,
  viewMode,
  onQueryChange,
  onThemeChange,
  onViewModeChange,
  onDismissQueryError,
  showViewSwitcher = true,
}: TopNavBarProps) {
  const [searchInput, setSearchInput] = useState('')
  const lastRequestedSearchRef = useRef<string | null>(null)

  const runSearch = useCallback(
    (term: string) => {
      lastRequestedSearchRef.current = term
      onQueryChange({ type: 'search', term })
    },
    [onQueryChange],
  )

  useEffect(() => {
    const term = searchInput.trim()
    if (disabled || term.length < 2 || lastRequestedSearchRef.current === term) {
      return
    }

    const timeout = window.setTimeout(() => runSearch(term), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timeout)
  }, [disabled, runSearch, searchInput])

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') {
      return
    }

    event.preventDefault()
    const term = searchInput.trim()
    if (term.length > 0) {
      runSearch(term)
    }
  }

  return (
    <>
      <header className="app-top-bar">
        <Flex
          flexDirection="row"
          flexWrap="wrap"
          alignItems="center"
          justifyContent="space-between"
          gap="24"
          className="top-nav-bar"
        >
          <Flex flexDirection="row" alignItems="center" gap="12" className="top-nav-brand">
            <Box className="brand-mark" padding="8" borderRadius="lg">
              <ShareOutlineIcon aria-hidden="true" />
            </Box>
            <Flex gap="2">
              <Flex flexDirection="row" alignItems="center" gap="8">
                <Typography as="h1" variant="subheading-large">
                  AMR Graph Explorer
                </Typography>
                <ReadOnlyTag size="small">CARD</ReadOnlyTag>
              </Flex>
              <Typography variant="body-small" className="top-nav-subtitle">
                Antimicrobial resistance, connected
              </Typography>
            </Flex>
          </Flex>
          {showViewSwitcher && (
            <Tabs<ViewMode>
              value={viewMode}
              onChange={onViewModeChange}
              size="small"
              onBackground="default"
              className="top-nav-view-switcher"
              htmlAttributes={{ 'aria-label': 'Explorer view' }}
            >
              <Tabs.Tab id="canvas" isDisabled={disabled}>
                Canvas
              </Tabs.Tab>
              <Tabs.Tab id="atlas" isDisabled={disabled}>
                Atlas
              </Tabs.Tab>
            </Tabs>
          )}
          <div className="top-nav-search">
            <TextInput
              placeholder="Search pathogens, resistance genes, or drug classes…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              htmlAttributes={{
                onKeyDown: handleSearchKeyDown,
                'aria-label': 'Search pathogens, resistance genes, or drug classes…',
              }}
              isDisabled={disabled}
              isLoading={isQuerying}
              isClearable
              isFluid
              size="medium"
              leadingElement={<MagnifyingGlassOutlineIcon />}
            />
          </div>
          <Flex flexDirection="row" alignItems="center" gap="16" className="top-nav-preferences">
            <Flex flexDirection="row" alignItems="center" gap="8" className="top-nav-state">
              <StatusIndicator variant={disabled ? 'warning' : 'success'} />
              <Typography variant="body-small">
                {disabled ? 'Preparing database' : 'Local database ready'}
              </Typography>
            </Flex>
            <Typography variant="code" className="query-timing">
              {isQuerying ? 'Running…' : `${elapsedMs === null ? '—' : elapsedMs.toFixed(1)} ms`}
            </Typography>
            <IconButton
              description={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              size="small"
              onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <SunOutlineIcon /> : <MoonOutlineIcon />}
            </IconButton>
          </Flex>
        </Flex>
      </header>
      {(queryError !== null || noResults) && (
        <div className="top-nav-notices">
          {queryError !== null && (
            <Banner
              variant="danger"
              isAlert
              isCloseable
              hasIcon
              onClose={onDismissQueryError}
            >
              <Banner.Header>Query failed</Banner.Header>
              <Banner.Description>{queryError}</Banner.Description>
            </Banner>
          )}
          {noResults && (
            <Banner variant="info" hasIcon htmlAttributes={{ role: 'status' }}>
              No results match the current search and filters. Try lowering the prevalence threshold.
            </Banner>
          )}
        </div>
      )}
    </>
  )
}

export default TopNavBar
