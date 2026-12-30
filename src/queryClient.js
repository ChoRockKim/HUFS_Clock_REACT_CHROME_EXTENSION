import { QueryClient, defaultShouldDehydrateQuery } from '@tanstack/react-query'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'

export const PERSIST_MAX_AGE = 1000 * 60 * 60 * 24 * 3 // 3일간 오프라인 캐시 유지

function isSchoolDataQuery(query) {
  return Array.isArray(query?.queryKey) && query.queryKey[0] === 'schoolData'
}

function isWithinPersistMaxAge(dataUpdatedAt, now = Date.now()) {
  return (
    typeof dataUpdatedAt === 'number' &&
    dataUpdatedAt > 0 &&
    now - dataUpdatedAt <= PERSIST_MAX_AGE
  )
}

export function shouldDehydrateQuery(query) {
  if (isSchoolDataQuery(query)) {
    const hasData = query.state.data !== undefined && query.state.data !== null
    const validStatus =
      defaultShouldDehydrateQuery(query) || query.state.status === 'error'
    return validStatus && hasData && isWithinPersistMaxAge(query.state.dataUpdatedAt)
  }
  return defaultShouldDehydrateQuery(query)
}

// 1-1. 쿼리 클라이언트 설정
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24,
      staleTime: 1000 * 60 * 5,
    },
  },
})

// 1-2. AsyncStorage 래퍼 생성
const localStoragePersister = {
  getItem: async (key) => {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem: async (key, value) => {
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // localStorage를 사용할 수 없는 환경에서는 저장을 건너뛴다
    }
  },
  removeItem: async (key) => {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // localStorage를 사용할 수 없는 환경에서는 삭제를 건너뛴다
    }
  },
}

// 1-3. 퍼시스터 생성
export const persister = createAsyncStoragePersister({
  storage: localStoragePersister,
  deserialize: (cachedString) => {
    const persistedClient = JSON.parse(cachedString)
    if (Array.isArray(persistedClient?.clientState?.queries)) {
      const now = Date.now()
      persistedClient.clientState.queries = persistedClient.clientState.queries.filter(
        (query) =>
          !isSchoolDataQuery(query) ||
          isWithinPersistMaxAge(query?.state?.dataUpdatedAt, now),
      )
    }
    return persistedClient
  },
})

// 1-4. 캐시 스키마 버전 (queryKey 구조나 응답 형태를 바꿀 때만 수동으로 올림)
export const CACHE_SCHEMA_VERSION = 'v1'

export const persistOptions = {
  persister,
  buster: CACHE_SCHEMA_VERSION,
  maxAge: PERSIST_MAX_AGE,
  dehydrateOptions: {
    shouldDehydrateQuery,
  },
}
