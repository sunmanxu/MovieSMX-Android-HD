/**
 * 弹幕：直连家里 PC 上的弹幕聚合服务（danmu-api，兼容 DanDanPlay 那套 v2 接口）。
 *
 * 桌面版由 Electron 主进程请求 127.0.0.1:9321；平板是另一台设备，走 PC 的局域网
 * 9322（PC 上已把 9322 转到 9321 并放行防火墙）。地址可在设置里改。
 */

import type { DanmakuHit, DanmakuItem, DanmakuResult } from '@shared/types'

const DEFAULT_BASE = 'http://192.168.31.144:9322'
const BASE_KEY = 'smx.danmaku.base'
const PICK_KEY = 'smx.danmaku.pick'
const TIMEOUT = 25000

function readBase(): string {
  try {
    const v = localStorage.getItem(BASE_KEY)?.trim()
    if (v) return v.replace(/\/+$/, '')
  } catch {
    /* localStorage 不可用就用默认 */
  }
  return DEFAULT_BASE
}

let base = readBase()

export function danmakuBase(): string {
  return base
}

/** 设置里改地址：留空就是回到默认 */
export function setDanmakuBase(v: string): void {
  const clean = v.trim().replace(/\/+$/, '')
  base = clean || DEFAULT_BASE
  try {
    if (clean) localStorage.setItem(BASE_KEY, clean)
    else localStorage.removeItem(BASE_KEY)
  } catch {
    /* 存不进去就这次生效 */
  }
}

async function getJson<T>(path: string): Promise<T> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT)
  try {
    const res = await fetch(`${base}${path}`, {
      signal: ctl.signal,
      headers: { Accept: 'application/json' }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

/** 「迷宫饭(2023)【日番】from bilibili」→「迷宫饭」 */
function normalTitle(raw: string): string {
  return raw
    .replace(/from\s+\S+$/i, '')
    .replace(/[（(][^)）]*[)）]/g, '')
    .replace(/【[^】]*】/g, '')
    .replace(/[\s·:：\-—_,，.。!！?？'"“”‘’]/g, '')
    .toLowerCase()
    .trim()
}

/** 「…from bilibili」/ source 字段 → 站点代号 */
function sourceOf(animeTitle?: string, raw?: string): string | undefined {
  const hit = raw || /from\s+([A-Za-z0-9]+)\s*$/i.exec(String(animeTitle ?? ''))?.[1]
  return hit ? hit.toLowerCase() : undefined
}

interface AnimeHit {
  animeId: number
  animeTitle: string
  typeDescription?: string
  episodeCount?: number
  source?: string
}

interface EpisodeHit {
  episodeId: number
  episodeTitle?: string
  episodeNumber?: string
}

interface CommentRaw {
  p?: string
  m?: string
  t?: number
}

function toHex(color: string | undefined): string {
  const n = Number(color ?? 16777215)
  if (!Number.isFinite(n) || n === 16777215) return ''
  return `#${n.toString(16).padStart(6, '0')}`
}

/** 把 p 字段（time,mode,color,[source]）拆开 */
function toItem(raw: CommentRaw): DanmakuItem | null {
  const text = (raw.m ?? '').trim()
  if (!text) return null
  const parts = (raw.p ?? '').split(',')
  const time = Number(raw.t ?? parts[0] ?? 0)
  if (!Number.isFinite(time) || time < 0) return null
  const mode = Number(parts[1] ?? 1) || 1
  return { time, text, color: toHex(parts[2]), mode }
}

/** 「第3集 / HD中字 / 正片」里抠集数，抠不到就按索引 */
function episodeNo(epLabel: string, epIndex: number): number {
  return Number(/(\d+)/.exec(epLabel)?.[1] ?? epIndex + 1) || epIndex + 1
}

async function loadComments(episodeId: number): Promise<DanmakuItem[]> {
  const data = await getJson<{ comments?: CommentRaw[] }>(
    `/api/v2/comment/${episodeId}?withRelated=true&chConvert=1`
  )
  return (data.comments ?? [])
    .map(toItem)
    .filter((c): c is DanmakuItem => Boolean(c))
    .sort((a, b) => a.time - b.time)
}

/* ------------------------------------------------------------ 手动指定 */

const cache = new Map<string, { at: number; result: DanmakuResult }>()

interface Pick {
  animeId: number
  animeTitle: string
  at: number
}

const pickCache = new Map<string, Pick>()
let pickLoaded = false

function loadPicks(): void {
  if (pickLoaded) return
  pickLoaded = true
  try {
    const raw = localStorage.getItem(PICK_KEY)
    if (!raw) return
    const obj = JSON.parse(raw) as Record<string, Pick>
    for (const [k, v] of Object.entries(obj ?? {})) {
      if (v && typeof v.animeId === 'number') pickCache.set(k, v)
    }
  } catch {
    /* 还没挑过就没有这条记录 */
  }
}

function savePicks(): void {
  try {
    const obj: Record<string, Pick> = {}
    for (const [k, v] of pickCache) obj[k] = v
    localStorage.setItem(PICK_KEY, JSON.stringify(obj))
  } catch {
    /* 写不进去不影响这次播放 */
  }
}

function savePick(key: string, animeId: number, animeTitle: string): void {
  pickCache.set(key, { animeId, animeTitle, at: Date.now() })
  savePicks()
}

/** 撤销手动指定：这部片回到自动匹配 */
export function forgetPick(name: string): boolean {
  loadPicks()
  const key = normalTitle(name)
  const had = pickCache.delete(key)
  if (!had) return false
  savePicks()
  for (const k of [...cache.keys()]) {
    if (k.startsWith(`${key}|`)) cache.delete(k)
  }
  return true
}

/** 手动搜索：把候选列表原样交给界面挑 */
export async function searchDanmaku(keyword: string): Promise<DanmakuHit[]> {
  const kw = keyword.trim()
  if (!kw) return []
  try {
    const r = await getJson<{ animes?: AnimeHit[] }>(
      `/api/v2/search/anime?keyword=${encodeURIComponent(kw)}`
    )
    return (r.animes ?? []).map((a) => ({
      animeId: a.animeId,
      animeTitle: a.animeTitle,
      typeDescription: a.typeDescription,
      episodeCount: a.episodeCount,
      source: sourceOf(a.animeTitle, a.source)
    }))
  } catch {
    return []
  }
}

/** 从指定条目取某一集的弹幕（手动挑完、以及之后自动复用都走这里） */
export async function fetchDanmakuFrom(
  animeId: number,
  epLabel: string,
  epIndex: number,
  remember?: { name: string; animeTitle: string }
): Promise<DanmakuResult> {
  const epNo = episodeNo(epLabel, epIndex)
  try {
    const detail = await getJson<{ bangumi?: { animeTitle?: string; episodes?: EpisodeHit[] } }>(
      `/api/v2/bangumi/${animeId}`
    )
    const eps = detail.bangumi?.episodes ?? []
    if (!eps.length) return { ok: false, count: 0, comments: [], error: '这个条目下面没有剧集' }

    const ep =
      eps.find((e) => Number(e.episodeNumber) === epNo) ??
      eps[Math.min(epIndex, eps.length - 1)] ??
      (eps[0] as EpisodeHit)

    const list = await loadComments(ep.episodeId)
    if (!list.length) {
      return { ok: false, count: 0, comments: [], error: `这个条目的第 ${epNo} 集还没有弹幕` }
    }

    if (remember?.name) savePick(normalTitle(remember.name), animeId, remember.animeTitle)
    const animeTitle = detail.bangumi?.animeTitle ?? remember?.animeTitle
    const result: DanmakuResult = {
      ok: true,
      count: list.length,
      comments: list,
      episodeTitle: ep.episodeTitle,
      animeTitle,
      source: sourceOf(animeTitle),
      ...(remember?.name ? { picked: remember.animeTitle } : {})
    }
    cache.set(`${normalTitle(remember?.name ?? '')}|${epNo}`, { at: Date.now(), result })
    return result
  } catch (err) {
    return { ok: false, count: 0, comments: [], error: `弹幕服务没响应：${(err as Error).message}` }
  }
}

export async function fetchDanmaku(
  name: string,
  epLabel: string,
  epIndex: number
): Promise<DanmakuResult> {
  const title = name.trim()
  if (!title) return { ok: false, count: 0, comments: [], error: '没有片名，找不到弹幕' }
  const epNo = episodeNo(epLabel, epIndex)
  const key = `${normalTitle(title)}|${epNo}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 20 * 60_000) return hit.result

  loadPicks()
  const picked = pickCache.get(normalTitle(title))
  if (picked) {
    const fromPick = await fetchDanmakuFrom(picked.animeId, epLabel, epIndex)
    if (fromPick.ok) return { ...fromPick, picked: picked.animeTitle }
    /* 挑过的条目这集没弹幕，退回自动匹配再试一次 */
  }

  try {
    const search = await getJson<{ animes?: AnimeHit[] }>(
      `/api/v2/search/anime?keyword=${encodeURIComponent(title)}`
    )
    const target = normalTitle(title)
    const list = search.animes ?? []
    const best =
      list.find((a) => normalTitle(a.animeTitle) === target) ??
      list.find(
        (a) =>
          normalTitle(a.animeTitle).includes(target) || target.includes(normalTitle(a.animeTitle))
      ) ??
      list[0]
    if (!best) return { ok: false, count: 0, comments: [], error: '弹幕库里没有这部' }

    const eps = await getJson<{ animes?: (AnimeHit & { episodes?: EpisodeHit[] })[] }>(
      `/api/v2/search/episodes?anime=${encodeURIComponent(normalTitle(best.animeTitle))}&episode=${epNo}`
    )
    const candidates = (eps.animes ?? []).flatMap((a) => a.episodes ?? [])
    if (!candidates.length) {
      return { ok: false, count: 0, comments: [], error: `没找到第 ${epNo} 集的弹幕` }
    }

    /* 同名条目常常好几个（电影版/续集/不同字幕组），几个一起问，谁先拿到用谁 */
    const winner = await new Promise<{ ep: EpisodeHit; list: DanmakuItem[] } | null>((resolve) => {
      const pool = candidates.slice(0, 3)
      let left = pool.length
      let bestEp: { ep: EpisodeHit; list: DanmakuItem[] } | null = null
      let settled = false
      const finish = (): void => {
        if (settled) return
        settled = true
        resolve(bestEp)
      }
      for (const ep of pool) {
        void (async () => {
          try {
            const list = await loadComments(ep.episodeId)
            if (list.length) {
              if (!settled) {
                settled = true
                resolve({ ep, list })
              }
              return
            }
          } catch {
            /* 这一集问不到就等别的候选 */
          }
          if (!bestEp) bestEp = { ep, list: [] }
          if (--left <= 0) finish()
        })()
      }
    })
    if (!winner || !winner.list.length) {
      return { ok: false, count: 0, comments: [], error: `弹幕库里第 ${epNo} 集还没有人发弹幕` }
    }

    const result: DanmakuResult = {
      ok: true,
      count: winner.list.length,
      comments: winner.list,
      episodeTitle: winner.ep.episodeTitle,
      animeTitle: best.animeTitle,
      source: sourceOf(best.animeTitle, best.source)
    }
    cache.set(key, { at: Date.now(), result })
    return result
  } catch (err) {
    return {
      ok: false,
      count: 0,
      comments: [],
      error: `连不上弹幕服务（${base}）：${(err as Error).message}`
    }
  }
}
