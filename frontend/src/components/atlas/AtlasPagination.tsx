import { Flex, OutlinedButton, Typography } from '@neo4j-ndl/react'

interface AtlasPaginationProps {
  isReady: boolean
  isLoading: boolean
  currentPage: number
  totalPages: number
  totalCount: number
  pageSize: number
  itemCount: number
  onPageChange: (page: number) => void
}

export function AtlasPagination({
  isReady,
  isLoading,
  currentPage,
  totalPages,
  totalCount,
  pageSize,
  itemCount,
  onPageChange,
}: AtlasPaginationProps) {
  const firstItem = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const lastItem = totalCount === 0 ? 0 : firstItem + itemCount - 1

  return (
    <Flex
      flexDirection="row"
      alignItems="center"
      justifyContent="space-between"
      flexWrap="wrap"
      gap="12"
      className="atlas-footer"
    >
      <Typography
        variant="body-small"
        className="atlas-range"
        htmlAttributes={{ 'aria-live': 'polite' }}
      >
        Showing {firstItem}–{lastItem} of {totalCount}
      </Typography>
      <Flex flexDirection="row" alignItems="center" gap="8" className="atlas-pagination">
        <OutlinedButton
          size="small"
          variant="neutral"
          isDisabled={!isReady || isLoading || currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
        >
          Previous
        </OutlinedButton>
        <Typography variant="body-small" className="atlas-page-status">
          {totalPages === 0 ? 'No pages' : `Page ${currentPage} of ${totalPages}`}
        </Typography>
        <OutlinedButton
          size="small"
          variant="neutral"
          isDisabled={!isReady || isLoading || currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
        >
          Next
        </OutlinedButton>
      </Flex>
    </Flex>
  )
}
