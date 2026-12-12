import type { AppSettings, CatKey, FavoriteItem, HistoryItem, Vod, VodBundle } from '@shared/types'
import * as svc from './service'
import { appInfo, getSettings, setSettings } from './stores'
import { resolvePlayUrl } from './resolve'
import { checkMedia } from './mediaCheck'
import { pickPlayable } from './pickSource'

/** 搜索分片：桌面版靠主进程 send，这里用本地订阅表分发 */
const searchListeners = new Set<(streamId: string, bundles: VodBundle[]) => void>()

const noop = (): void => {}
const unsub = (): void => noop()

function buildApi(): Window['api'] {
  return {
    info: appInfo,
    openExternal: async (url: string) => {
      if (/^https?:\/\//i.test(url)) window.open(url, '_blank')
    },

    settings: {
      get: async () => getSettings(),
      set: async (patch: Partial<AppSettings>) => setSettings(patch)
    },

    doubanLogin: async () => ({
      ok: false,
      error: '平板端暂未支持一键登录，请到设置里粘贴 Cookie'
    }),
    doubanInterests: async () => ({ ok: false, total: 0, items: [], error: '暂未支持' }),

    subs: {
      list: async () => svc.listSubs(),
      add: async (url: string, name?: string) => svc.addSub(url, name),
      remove: async (id: string) => svc.removeSub(id),
      toggle: async (id: string, enabled: boolean) => svc.toggleSub(id, enabled),
      sync: async (id: string) => svc.syncSub(id),
      syncAll: async () => svc.syncAll()
    },

    home: async () => svc.home(),
    homeCached: async () => svc.homeCached(),
    ip: { feed: async () => ({ items: [], running: false, done: 0, total: 0, at: 0 }) },
    categoryFeed: async (bucket: CatKey, page: number) => svc.categoryFeed(bucket, page),

    search: async (wd: string, streamId?: string) =>
      svc.search(wd, (bundles) => {
        for (const fn of searchListeners) fn(streamId ?? '', bundles)
      }),
    onSearchChunk: (fn: (streamId: string, bundles: VodBundle[]) => void) => {
      searchListeners.add(fn)
      return () => searchListeners.delete(fn)
    },

    detail: async (siteId: string, vodId: string) => svc.detail(siteId, vodId),
    play: async (siteId: string, vodId: string) => svc.playPayload(siteId, vodId),
    others: async (siteId: string, vodId: string, name: string) =>
      svc.otherSources(siteId, vodId, name),

    danmaku: async () => ({ ok: false, count: 0, comments: [], error: '平板端暂未接弹幕' }),
    resolve: async (url: string, referer?: string) => {
      const r = await resolvePlayUrl(url, referer)
      return { ok: r.ok, url: r.url, direct: r.direct, error: r.error }
    },

    /* 安卓端新增（桌面版没有）：播放前实测线路是否真的能播 */
    check: async (url: string, referer?: string) => checkMedia(url, referer),
    pick: async (cands: Vod[], lineIndex: number, epIndex: number) =>
      pickPlayable(cands, lineIndex, epIndex),

    meta: {
      detail: async () => null,
      comments: async () => [],
      touch: async () => null,
      hints: async () => [],
      warm: async () => 0,
      onRating: unsub
    },

    library: {
      history: async () => svc.historyGroups(),
      record: async (item: HistoryItem) => svc.recordHistory(item),
      removeHistory: async (siteId: string, vodId: string) => svc.removeHistory(siteId, vodId),
      clearHistory: async () => svc.clearHistory(),
      favorites: async () => svc.favorites(),
      addFavorite: async (item: FavoriteItem) => svc.addFavorite(item),
      removeFavorite: async (siteId: string, vodId: string) => svc.removeFavorite(siteId, vodId)
    },

    live: async (refresh?: boolean) => svc.live(Boolean(refresh)),

    update: {
      check: async () => ({ ok: false, current: '0.1.0', error: '安卓版不带应用内更新' }),
      download: async () => ({ ok: false, error: '安卓版不带应用内更新' }),
      install: async () => ({ ok: false, error: '安卓版不带应用内更新' }),
      onProgress: unsub
    },

    win: {
      min: noop,
      max: noop,
      close: noop,
      state: async () => ({ maximized: false, fullScreen: true, pinned: false }),
      mini: async () => false,
      pin: async () => false,
      onMini: unsub,
      answerClose: noop,
      onCloseRequest: unsub,
      onState: unsub,
      onMouseNav: unsub
    }
  } as unknown as Window['api']
}

export { buildApi }
