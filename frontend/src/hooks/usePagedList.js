import { useEffect, useState } from 'react'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'

// Waits until typing stops, so the server is not asked at every letter.
export function useSettled(value, ms = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

// A long list read from the server a page at a time. `fetchPage({ page, ...params })` answers with
// { [rowsKey]: [...], total, page, hasMore }. Empty filters are left out of the request.
export function usePagedList({ queryKey, params = {}, fetchPage, rowsKey }) {
  const wanted = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null))
  const query = useInfiniteQuery({
    queryKey: [...queryKey, 'pages', wanted],
    queryFn: ({ pageParam }) => fetchPage({ ...wanted, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  })
  // A bill made while someone is reading moves the rest down by one, so the same row can arrive twice.
  const rows = [...new Map((query.data?.pages || []).flatMap((p) => p[rowsKey]).map((row) => [row._id, row])).values()]
  const total = query.data?.pages.at(-1)?.total ?? 0
  return { ...query, rows, total, left: query.hasNextPage ? Math.max(0, total - rows.length) : 0 }
}
