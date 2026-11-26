import { Fragment } from 'react'
import type { QueryFilters } from '../../types/amr'
import type { PrevalenceBreakdownRow } from '../../types/inspector'
import {
  breakdownDistribution,
  formatPercent,
  MISSING_VALUE,
} from '../inspectorHelpers'

const BREAKDOWN_COLUMN_COUNT = 10

interface BreakdownTableProps {
  rows: PrevalenceBreakdownRow[]
  filters: QueryFilters
  expandedRowKey: string | null
  onToggleRow: (rowKey: string | null) => void
}

export function BreakdownTable({
  rows,
  filters,
  expandedRowKey,
  onToggleRow,
}: BreakdownTableProps) {
  const activeModeLabel = filters.includeStrictVariants ? 'strict variant' : 'perfect'
  const otherModeLabel = filters.includeStrictVariants ? 'perfect' : 'strict variant'

  return (
    <>
      <p className="inspector-muted">
        Distribution columns show {activeModeLabel} values. Expand a row or hover a distribution
        value to see the {otherModeLabel} values.
      </p>
      <div className="inspector-breakdown-scroll">
        <table className="inspector-breakdown">
          <thead>
            <tr>
              <th scope="col">Counterpart</th>
              <th scope="col">Perfect %</th>
              <th scope="col">Perfect source</th>
              <th scope="col">Strict variant %</th>
              <th scope="col">Strict variant source</th>
              <th scope="col">Chromosome %</th>
              <th scope="col">Plasmid %</th>
              <th scope="col">WGS %</th>
              <th scope="col">Genomic island %</th>
              <th scope="col">
                <span className="inspector-visually-hidden">Mode details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const rowKey = row.counterpartId
              const isExpanded = expandedRowKey === rowKey
              const active = breakdownDistribution(row, filters.includeStrictVariants)
              const other = breakdownDistribution(row, !filters.includeStrictVariants)
              const otherModeTitle = `${otherModeLabel}: Chromosome ${formatPercent(
                other.chromosome,
              )}, Plasmid ${formatPercent(other.plasmid)}, WGS ${formatPercent(
                other.wgs,
              )}, Genomic island ${formatPercent(other.genomicIsland)}`

              return (
                <Fragment key={rowKey}>
                  <tr>
                    <th scope="row">
                      {row.isPriority && (
                        <span
                          className="inspector-priority-marker"
                          title="Priority pathogen"
                          aria-label="Priority pathogen"
                        >
                          ★
                        </span>
                      )}
                      {row.counterpartName}
                    </th>
                    <td>{formatPercent(row.perfectPct)}</td>
                    <td>{row.perfectSource ?? MISSING_VALUE}</td>
                    <td>{formatPercent(row.strictVariantPct)}</td>
                    <td>{row.strictVariantSource ?? MISSING_VALUE}</td>
                    <td title={otherModeTitle}>{formatPercent(active.chromosome)}</td>
                    <td title={otherModeTitle}>{formatPercent(active.plasmid)}</td>
                    <td title={otherModeTitle}>{formatPercent(active.wgs)}</td>
                    <td title={otherModeTitle}>{formatPercent(active.genomicIsland)}</td>
                    <td>
                      <button
                        type="button"
                        className="inspector-breakdown-toggle"
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Hide' : `Show ${otherModeLabel}`} distribution for ${row.counterpartName}`}
                        onClick={() => onToggleRow(isExpanded ? null : rowKey)}
                      >
                        {isExpanded ? 'Hide' : `Show ${otherModeLabel}`}
                      </button>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="inspector-breakdown-detail">
                      <td colSpan={BREAKDOWN_COLUMN_COUNT}>
                        <strong>
                          {otherModeLabel === 'perfect' ? 'Perfect' : 'Strict variant'} mode:
                        </strong>{' '}
                        Chromosome {formatPercent(other.chromosome)} · Plasmid{' '}
                        {formatPercent(other.plasmid)} · WGS {formatPercent(other.wgs)} · Genomic
                        island {formatPercent(other.genomicIsland)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
