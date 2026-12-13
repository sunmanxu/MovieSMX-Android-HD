import type { UpdateInfo } from '@shared/types'
import { httpJson } from './http'

/**
 * 从 GitHub 查最新版本（公开仓库，匿名 API 即可，60 次/小时够用）。
 *
 * 版本来源优先级：
 * 1. 最新 Release 的 tag（发版标准做法：打 tag + 建 Release，正文写更新说明、附 APK）
 * 2. 没有 Release 时退回最新 tag
 * 3. 都没有 → 视为已最新
 *
 * 安卓没有应用内下载安装（平板装 APK 交给系统），所以这里只负责「有没有新版本」。
 */
const REPO = 'sunmanxu/MovieSMX-Android-HD'
const API = `https://api.github.com/repos/${REPO}`
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`

export interface ApkSource {
  name: string
  url: string
}

/**
 * 安装包的多条下载线路，按实测可用性排序。
 *
 * GitHub 直连在国内不走代理时经常只有几十 KB/s，58MB 的包要下半小时。
 * 这里挂几个公共加速前缀，下载时按顺序试，速度起不来就自动换下一条。
 * 镜像只做转发，包本身还是 GitHub 上那个；下完原生层会校验 zip 头，防止镜像回错误页。
 *
 * 2026-12 实测：gh-proxy.com 可用；ghproxy.net / ghfast.top / moeyy 在这条网络下超时，
 * 留在列表里当兜底，不通就由换线逻辑跳过。
 */
const MIRRORS: { name: string; prefix: string }[] = [
  { name: 'GitHub 直连', prefix: '' },
  { name: 'gh-proxy.com', prefix: 'https://gh-proxy.com/' },
  { name: 'ghproxy.net', prefix: 'https://ghproxy.net/' },
  { name: 'ghfast.top', prefix: 'https://ghfast.top/' },
  { name: 'moeyy 镜像', prefix: 'https://github.moeyy.xyz/' }
]

export function apkSources(url?: string): ApkSource[] {
  if (!url) return []
  return MIRRORS.map((m) => ({ name: m.name, url: m.prefix ? m.prefix + url : url }))
}

/** 版本号转数字数组：v1.2.3 → [1,2,3] */
function parseVer(v: string): number[] {
  return String(v)
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map((x) => parseInt(x, 10) || 0)
}

/** 比较版本：a>b 返回 1，相等 0，a<b 返回 -1 */
export function cmpVer(a: string, b: string): number {
  const A = parseVer(a)
  const B = parseVer(b)
  const n = Math.max(A.length, B.length)
  for (let i = 0; i < n; i++) {
    const d = (A[i] ?? 0) - (B[i] ?? 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}

type Res = { reachable: boolean; data: unknown }

/**
 * GitHub API 的多条线路。
 *
 * 直连 api.github.com 在部分网络（尤其开了分应用代理的平板上）会被 RST，
 * 表现为点了版本号只回「没连上」。这几个前缀是公共加速，转发 API 也行，
 * 按顺序试，哪条先通就用哪条。
 */
const API_MIRRORS = ['', 'https://gh-proxy.com/', 'https://ghfast.top/']

/**
 * 走原生 httpJson（CapacitorHttp / OkHttp），不走 WebView 的 fetch。
 * WebView 里 fetch 打 api.github.com 会被 CORS 和证书链两头卡，表现就是「点了没反应」；
 * 换原生通道后和采集站用的是同一条路，超时也能干净地回到上层。
 */
async function getJson(url: string, ms = 6000): Promise<Res> {
  for (let i = 0; i < API_MIRRORS.length; i++) {
    const prefix = API_MIRRORS[i]
    try {
      const data = await httpJson<unknown>(prefix + url, {
        timeout: i === 0 ? ms : 4500,
        retries: 0,
        headers: { Accept: 'application/vnd.github+json' }
      })
      return { reachable: true, data }
    } catch (e) {
      // 4xx/3xx 说明网是通的，只是这个接口没给东西（限速 403、仓库空 404），别当成断网
      const msg = String((e as Error)?.message ?? '')
      if (/HTTP [23-4]\d\d/.test(msg)) return { reachable: true, data: null }
    }
  }
  return { reachable: false, data: null }
}

interface GhRelease {
  tag_name?: string
  body?: string
  published_at?: string
  assets?: { name?: string; browser_download_url?: string; size?: number }[]
}
interface GhTag {
  name?: string
}

export async function checkUpdate(current: string): Promise<UpdateInfo> {
  const cur = String(current || '0.1.0').replace(/^v/i, '')

  const rel = await getJson(`${API}/releases/latest`)
  const r = rel.data as GhRelease | null
  if (r && r.tag_name) {
    const latest = String(r.tag_name).replace(/^v/i, '')
    const asset = (r.assets ?? []).find((a) => /\.apk$/i.test(String(a.name ?? '')))
    return {
      ok: true,
      current: cur,
      latest,
      hasUpdate: cmpVer(latest, cur) > 0,
      notes: r.body ?? '',
      publishedAt: r.published_at ?? '',
      assetName: asset?.name,
      assetUrl: asset?.browser_download_url,
      size: asset?.size
    }
  }

  const tg = await getJson(`${API}/tags`)
  const list = Array.isArray(tg.data) ? (tg.data as GhTag[]) : []
  const names = list
    .map((t) => String(t.name ?? ''))
    .filter((n) => /^v?\d+\.\d+/.test(n))
    .sort((a, b) => cmpVer(b, a))
  if (names.length) {
    const latest = names[0].replace(/^v/i, '')
    return { ok: true, current: cur, latest, hasUpdate: cmpVer(latest, cur) > 0 }
  }

  // 两个接口都没答复 = 网络不通；答复了但没数据 = 仓库还没发过版
  if (!rel.reachable && !tg.reachable) {
    return { ok: false, current: cur, error: '连不上 GitHub' }
  }
  return { ok: true, current: cur, hasUpdate: false }
}
