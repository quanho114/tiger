// Tiger Admin — Menu Intelligence lifecycle (web-only).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AdminMenuItem } from '../types'
import type { CoverageReport, ProfileDetail, ProfileStatus } from './types'
import { fetchCoverage, fetchMenuItems, fetchProfile } from './api'

export type DishFilter = 'needs' | 'ready' | 'verified' | 'all'

export interface DishRow {
  item: AdminMenuItem
  status: ProfileStatus | 'UNKNOWN'
}

export function dishFilterOf(status: ProfileStatus | 'UNKNOWN'): DishFilter | null {
  if (status === 'KITCHEN_VERIFIED') return 'verified'
  if (status === 'READY_FOR_RECOMMENDATION') return 'ready'
  if (status === 'EMPTY' || status === 'PARTIAL') return 'needs'
  return null
}

export function useMenuIntelligence() {
  const [coverage, setCoverage] = useState<CoverageReport | null>(null)
  const [dishes, setDishes] = useState<AdminMenuItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [filter, setFilter] = useState<DishFilter>('needs')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ProfileDetail | null>(null)
  const [isDetailLoading, setIsDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const detailRequest = useRef(0)
  const currentSelection = useRef<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null)

  const notify = useCallback((text: string, type: 'success' | 'error') => {
    setNotice({ text, type })
    if (type === 'success') {
      setTimeout(() => {
        setNotice((current) => (current?.text === text ? null : current))
      }, 5000)
    }
  }, [])

  const reload = useCallback(async (showLoading = true) => {
    if (showLoading) setIsLoading(true)
    try {
      const [report, items] = await Promise.all([fetchCoverage(), fetchMenuItems()])
      setCoverage(report)
      setDishes(items.filter((item) => item.published))
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không tải được dữ liệu', 'error')
    } finally {
      if (showLoading) setIsLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void reload()
  }, [reload])

  const statusById: Map<string, ProfileStatus> = useMemo(() => {
    const map = new Map<string, ProfileStatus>()
    const entries: { id: string; status: ProfileStatus }[] = coverage?.items ?? []
    for (const entry of entries) map.set(entry.id, entry.status)
    return map
  }, [coverage])

  const rows: DishRow[] = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return dishes
      .map((item): DishRow => ({ item, status: statusById.get(item.id) ?? 'UNKNOWN' }))
      .filter(({ item, status }) => {
        if (filter !== 'all' && dishFilterOf(status) !== filter) return false
        if (keyword && !`${item.name} ${item.category_name ?? ''}`.toLowerCase().includes(keyword)) return false
        return true
      })
      .sort((a, b) => a.item.name.localeCompare(b.item.name, 'vi'))
  }, [dishes, statusById, filter, search])

  const loadDetail = useCallback(
    async (id: string, showLoading: boolean) => {
      const request = ++detailRequest.current
      setDetailError(null)
      setIsDetailLoading(showLoading)
      try {
        const profile = await fetchProfile(id)
        if (request !== detailRequest.current) return null
        setDetail(profile)
        return profile
      } catch (error) {
        if (request === detailRequest.current) {
          setDetailError(error instanceof Error ? error.message : 'Không tải được hồ sơ món')
        }
        return null
      } finally {
        if (request === detailRequest.current) setIsDetailLoading(false)
      }
    },
    []
  )

  const selectDish = useCallback((id: string) => {
    currentSelection.current = id
    setNotice(null)
    setSelectedId(id)
    setDetail(null)
    return loadDetail(id, true)
  }, [loadDetail])

  const closeDetail = useCallback(() => {
    currentSelection.current = null
    detailRequest.current += 1
    setSelectedId(null)
    setDetail(null)
    setDetailError(null)
    setIsDetailLoading(false)
  }, [])

  const refreshDetail = useCallback(async () => {
    await reload(false)
    return selectedId && currentSelection.current === selectedId
      ? loadDetail(selectedId, false)
      : null
  }, [reload, selectedId, loadDetail])

  return {
    coverage,
    rows,
    dishes,
    isLoading,
    reload,
    filter,
    setFilter,
    search,
    setSearch,
    selectedId,
    selectDish,
    closeDetail,
    detail,
    isDetailLoading,
    detailError,
    notice,
    notify,
    refreshDetail,
  }
}
