/**
 * 播放前预检。
 *
 * 各采集站背后的播放 CDN 会按出口 IP 封区域，同一个站不同片子可能挂在不同域名上，
 * 有的通、有的直接 403。等播放器自己报错要十几秒，用户对着黑屏。
 * 这里在挂播放器之前先拉一次 m3u8（就几 KB），
 *  - 通了：正常起播；
 *  - 403 / 连接重置：立刻标记这个域名，下次同域名直接跳过，马上去换源。
 */
import { httpText } from './http'

const BAD_KEY = 'moviesmx:bad-cdn'
/** 域名黑名单有效期：过了就再试一次，免得 CDN 换了策略还一直被记着 */
const BAD_TTL = 12 * 3600_000

type BadMap = Record<string, number>

function loadBad(): BadMap {
  try {
    const raw = localStorage.getItem(BAD_KEY)
    if (!raw) return {}
    const data = JSON.parse(raw) as BadMap
    const now = Date.now()
    const clean: BadMap = {}
    for (const [host, at] of Object.entries(data)) {
      if (typeof at === 'number' && now - at < BAD_TTL) clean[host] = at
    }
    return clean
  } catch {
    return {}
  }
}

function saveBad(map: BadMap): void {
  try {
    localStorage.setItem(BAD_KEY, JSON.stringify(map))
  } catch {
    /* 存不进去只影响跳过速度 */
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export function isBadCdn(url: string): boolean {
  const host = hostOf(url)
  return Boolean(host && loadBad()[host])
}

function markBad(url: string): void {
  const host = hostOf(url)
  if (!host) return
  const map = loadBad()
  map[host] = Date.now()
  saveBad(map)
}

/** 被封的典型回应：403、连接被重置、读不到数据 */
function looksBlocked(msg: string): boolean {
  return /HTTP 40[13]|403|reset|unexpected end of stream|ECONNRESET|Failed to fetch/i.test(msg)
}

export interface CheckResult {
  ok: boolean
  error?: string
  /** 是被 CDN 按区域拒了，而不是片源本身有问题 */
  blocked?: boolean
}

/** 拉一次播放列表判断能不能播。只验最外层，master 播放列表就够判断了 */
export async function checkMedia(url: string, referer?: string): Promise<CheckResult> {
  if (!/^https?:\/\//i.test(url)) return { ok: true }
  if (isBadCdn(url)) return { ok: false, error: '这个域名在本机被封了', blocked: true }
  try {
    const txt = await httpText(url, { timeout: 7000, referer, retries: 0 })
    if (/^\s*#EXTM3U/i.test(txt) || txt.length > 0) return { ok: true }
    return { ok: false, error: '播放列表是空的' }
  } catch (e) {
    const msg = String((e as Error)?.message ?? e)
    const blocked = looksBlocked(msg)
    if (blocked) markBad(url)
    return { ok: false, error: msg, blocked }
  }
}
