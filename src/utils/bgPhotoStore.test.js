import { describe, it, expect } from 'vitest'
import {
  STORE_META,
  STORE_DISPLAY,
  STORE_SOURCE,
  MAX_PHOTOS,
  BgPhotoStoreError,
  createBgPhotoStore,
} from './bgPhotoStore'

/**
 * IndexedDB의 핵심 계약(트랜잭션 원자성·롤백, readwrite 직렬화, 에러 주입)을 재현하는 테스트용 가짜 IDB.
 */
function createFakeIndexedDB({ openError = null, failOn = null } = {}) {
  const stores = new Map() // storeName -> { keyPath, data: Map }
  let rwChain = Promise.resolve()

  function snapshotStores(names) {
    const snap = new Map()
    for (const name of names) {
      const store = stores.get(name)
      snap.set(name, new Map(store.data))
    }
    return snap
  }

  function restoreStores(snap) {
    for (const [name, data] of snap.entries()) {
      stores.get(name).data = data
    }
  }

  function makeDb() {
    return {
      objectStoreNames: {
        contains: (name) => stores.has(name),
      },
      createObjectStore: (name, opts = {}) => {
        if (!stores.has(name)) {
          stores.set(name, { keyPath: opts.keyPath ?? null, data: new Map() })
        }
        return stores.get(name)
      },
      close: () => {},
      transaction: (storeNames, mode = 'readonly') => {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames]
        const tx = {
          error: null,
          oncomplete: null,
          onabort: null,
          onerror: null,
          _aborted: false,
          _ops: [],
          abort() {
            this._aborted = true
          },
          objectStore(name) {
            if (!names.includes(name) || !stores.has(name)) {
              throw new Error(`Unknown store: ${name}`)
            }
            const enqueue = (fn) => {
              const req = { result: undefined, error: null, onsuccess: null, onerror: null }
              tx._ops.push({ storeName: name, req, fn })
              return req
            }
            return {
              count: () => enqueue((s) => s.data.size),
              getAll: () => enqueue((s) => Array.from(s.data.values())),
              get: (key) => enqueue((s) => s.data.get(key)),
              add: (value) =>
                enqueue((s) => {
                  const key = s.keyPath ? value[s.keyPath] : undefined
                  if (s.data.has(key)) {
                    const err = new Error('Key already exists')
                    err.name = 'ConstraintError'
                    throw err
                  }
                  s.data.set(key, value)
                  return key
                }),
              put: (value, key) =>
                enqueue((s) => {
                  const actualKey = s.keyPath ? value[s.keyPath] : key
                  s.data.set(actualKey, value)
                  return actualKey
                }),
              delete: (key) =>
                enqueue((s) => {
                  s.data.delete(key)
                }),
            }
          },
        }

        const runTx = async () => {
          const snap = mode === 'readwrite' ? snapshotStores(names) : null
          let idx = 0
          while (idx < tx._ops.length) {
            if (tx._aborted) break
            const op = tx._ops[idx]
            idx += 1
            try {
              const injected = typeof failOn === 'function' ? failOn(op.storeName, idx) : null
              if (injected) throw injected
              const res = op.fn(stores.get(op.storeName))
              op.req.result = res
              op.req.onsuccess?.({ target: op.req })
            } catch (err) {
              op.req.error = err
              tx.error = err
              tx._aborted = true
              op.req.onerror?.({ target: op.req })
              break
            }
          }

          if (tx._aborted) {
            if (snap) restoreStores(snap)
            tx.onabort?.({ target: tx })
          } else {
            tx.oncomplete?.({ target: tx })
          }
        }

        if (mode === 'readwrite') {
          // 실제 IndexedDB처럼 동일 저장소에 대한 readwrite 트랜잭션을 직렬화한다
          rwChain = rwChain.then(() => new Promise((r) => setTimeout(r, 0)).then(runTx))
        } else {
          setTimeout(runTx, 0)
        }

        return tx
      },
    }
  }

  return {
    stores,
    factory: {
      open: () => {
        const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null }
        setTimeout(() => {
          if (openError) {
            req.error = openError
            req.onerror?.({ target: req })
            return
          }
          const db = makeDb()
          req.result = db
          if (stores.size === 0) {
            req.onupgradeneeded?.({ target: req })
          }
          req.onsuccess?.({ target: req })
        }, 0)
        return req
      },
    },
  }
}

function makeSamplePhoto(tag) {
  return {
    display: new Blob([`display-${tag}`], { type: 'image/webp' }),
    source: new Blob([`source-${tag}`], { type: 'image/webp' }),
    crop: { cx: 0.5, cy: 0.5, zoom: 1, aspect: 16 / 9 },
  }
}

describe('bgPhotoStore', () => {
  it('저장·목록 조회·display/source 읽기·크롭 수정·삭제가 동작하고 파일 이름은 저장하지 않는다', async () => {
    const fake = createFakeIndexedDB()
    const store = createBgPhotoStore(() => fake.factory)

    const added = await store.addPhoto(makeSamplePhoto('1'))
    expect(added.id).toMatch(/^[0-9a-f-]{36}$/i)
    expect(Object.keys(added).sort()).toEqual(['createdAt', 'crop', 'id'])

    const list = await store.listPhotos()
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe(added.id)

    expect(await (await store.getDisplay(added.id)).text()).toBe('display-1')
    expect(await (await store.getSource(added.id)).text()).toBe('source-1')

    const nextCrop = { cx: 0.4, cy: 0.6, zoom: 2, aspect: 16 / 9 }
    const nextDisplay = new Blob(['display-1-updated'], { type: 'image/webp' })
    const updated = await store.updateCrop(added.id, { display: nextDisplay, crop: nextCrop })
    expect(updated.crop).toEqual(nextCrop)
    expect(await (await store.getDisplay(added.id)).text()).toBe('display-1-updated')
    expect(await (await store.getSource(added.id)).text()).toBe('source-1')

    await store.deletePhoto(added.id)
    expect(await store.listPhotos()).toHaveLength(0)
    expect(await store.getDisplay(added.id)).toBeNull()
    expect(await store.getSource(added.id)).toBeNull()
  })

  it('P5. 5장 상태에서 더하거나 4장 상태에서 동시에 둘을 더해도 5장을 넘지 않는다', async () => {
    // Given: 이미 4장이 저장돼 있다
    const fake = createFakeIndexedDB()
    const store = createBgPhotoStore(() => fake.factory)
    for (let i = 0; i < 4; i += 1) {
      await store.addPhoto(makeSamplePhoto(`init-${i}`))
    }

    // When: 동시에 두 장을 추가한다 (두 탭 동시 업로드 상황)
    const results = await Promise.allSettled([
      store.addPhoto(makeSamplePhoto('concurrent-a')),
      store.addPhoto(makeSamplePhoto('concurrent-b')),
    ])

    // Then: 정확히 1건만 성공하고 1건은 limit 오류로 실패하며 총 5장을 넘지 않는다
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0].reason).toBeInstanceOf(BgPhotoStoreError)
    expect(rejected[0].reason.code).toBe('limit')
    expect(await store.listPhotos()).toHaveLength(MAX_PHOTOS)

    // 5장 상태에서 6번째를 추가해도 limit 오류
    await expect(store.addPhoto(makeSamplePhoto('sixth'))).rejects.toMatchObject({
      name: 'BgPhotoStoreError',
      code: 'limit',
    })
    expect(fake.stores.get(STORE_META).data.size).toBe(5)
    expect(fake.stores.get(STORE_DISPLAY).data.size).toBe(5)
    expect(fake.stores.get(STORE_SOURCE).data.size).toBe(5)
  })

  it('P6. 저장 중간 실패, 용량 부족, DB 열기 실패 시 정해진 오류가 나고 반쪽 데이터가 남지 않는다', async () => {
    // 1. 저장 중간 실패 (meta·display 쓴 뒤 source에서 실패)
    const midFailFake = createFakeIndexedDB({
      failOn: (storeName) => (storeName === STORE_SOURCE ? new Error('disk write failed') : null),
    })
    const midFailStore = createBgPhotoStore(() => midFailFake.factory)

    await expect(midFailStore.addPhoto(makeSamplePhoto('mid-fail'))).rejects.toMatchObject({
      name: 'BgPhotoStoreError',
      code: 'write',
    })
    // 트랜잭션 롤백으로 세 저장소 모두 반쪽 데이터가 없다
    expect(midFailFake.stores.get(STORE_META).data.size).toBe(0)
    expect(midFailFake.stores.get(STORE_DISPLAY).data.size).toBe(0)
    expect(midFailFake.stores.get(STORE_SOURCE).data.size).toBe(0)

    // 2. 용량 부족 (QuotaExceededError)
    const quotaErr = new Error('Quota exceeded')
    quotaErr.name = 'QuotaExceededError'
    const quotaFake = createFakeIndexedDB({
      failOn: (storeName) => (storeName === STORE_SOURCE ? quotaErr : null),
    })
    const quotaStore = createBgPhotoStore(() => quotaFake.factory)

    await expect(quotaStore.addPhoto(makeSamplePhoto('quota'))).rejects.toMatchObject({
      name: 'BgPhotoStoreError',
      code: 'quota',
    })
    expect(quotaFake.stores.get(STORE_META).data.size).toBe(0)
    expect(quotaFake.stores.get(STORE_DISPLAY).data.size).toBe(0)
    expect(quotaFake.stores.get(STORE_SOURCE).data.size).toBe(0)

    // 3. DB 열기 실패 (open 에러 및 indexedDB 없음)
    const openFailFake = createFakeIndexedDB({ openError: new Error('blocked') })
    const openFailStore = createBgPhotoStore(() => openFailFake.factory)
    await expect(openFailStore.listPhotos()).rejects.toMatchObject({
      name: 'BgPhotoStoreError',
      code: 'unavailable',
    })
    await expect(openFailStore.addPhoto(makeSamplePhoto('nope'))).rejects.toMatchObject({
      name: 'BgPhotoStoreError',
      code: 'unavailable',
    })

    const noIdbStore = createBgPhotoStore(() => undefined)
    await expect(noIdbStore.getDisplay('abc')).rejects.toMatchObject({
      name: 'BgPhotoStoreError',
      code: 'unavailable',
    })
  })
})
