import { httpJson } from './http'

/**
 * 各端安装包的下载清单。
 *
 * 平板 App 里也能把 PC 版和手机版下下来：三个端各自发在自己的 GitHub 仓库里，
 * 这里统一去 releases/latest 取版本、体积和资产地址，取不到就回退到写死的兜底值
 * （兜底值是上次发版时核对过的，断网也不会显示成空）。
 *
 * 走 httpJson（CapacitorHttp）而不是 fetch：WebView 里 fetch 打 api.github.com 会被卡。
 */

export type DlId = 'pc' | 'phone' | 'tablet'

export interface DlTarget {
  id: DlId
  /** 列表里的名字 */
  name: string
  /** 一行的副标：这是给谁装的 */
  sub: string
  repo: string
  assetRe: RegExp
  /** 拉不到 GitHub 时用的兜底（版本 / 字节数 / 直链） */
  fbVersion: string
  fbSize: number
  fbUrl: string
}

export const DL_TARGETS: DlTarget[] = [
  {
    id: 'pc',
    name: 'PC 电脑端',
    sub: 'Windows 安装包，双击装完即用',
    repo: 'sunmanxu/MovieSMX',
    assetRe: /\.exe$/i,
    fbVersion: '1.0.8',
    fbSize: 110501007,
    fbUrl:
      'https://github.com/sunmanxu/MovieSMX/releases/download/v1.0.8/MovieSMX-1.0.8-x64.exe'
  },
  {
    id: 'phone',
    name: '安卓手机端',
    sub: '竖屏版，手机用这套界面',
    repo: 'sunmanxu/MovieSMX-Android',
    assetRe: /\.apk$/i,
    fbVersion: '1.0.2',
    fbSize: 61001078,
    fbUrl:
      'https://github.com/sunmanxu/MovieSMX-Android/releases/download/v1.0.2/MovieSMX-Android-v1.0.2.apk'
  },
  {
    id: 'tablet',
    name: '安卓平板端',
    sub: '横屏版，就是你现在用的这个',
    repo: 'sunmanxu/MovieSMX-Android-HD',
    assetRe: /\.apk$/i,
    fbVersion: '1.0.2',
    fbSize: 61375401,
    fbUrl:
      'https://github.com/sunmanxu/MovieSMX-Android-HD/releases/download/v1.0.2/MovieSMX-Android-HD-v1.0.2.apk'
  }
]

export interface DlRow extends DlTarget {
  version: string
  size: number
  url: string
  /** 版本信息是不是刚从 GitHub 拿到的 */
  fresh: boolean
}

interface GhRelease {
  tag_name?: string
  assets?: { name?: string; size?: number; browser_download_url?: string }[]
}

/** GitHub API 的备用线路：直连被 RST 时靠这两个公共加速前缀兜住 */
const API_MIRRORS = ['', 'https://gh-proxy.com/', 'https://ghfast.top/']

async function one(t: DlTarget): Promise<DlRow> {
  for (let i = 0; i < API_MIRRORS.length; i++) {
    try {
      const r = await httpJson<GhRelease>(
        `${API_MIRRORS[i]}https://api.github.com/repos/${t.repo}/releases/latest`,
        { timeout: i === 0 ? 6000 : 4500, retries: 0, headers: { Accept: 'application/vnd.github+json' } }
      )
      const asset = (r.assets ?? []).find((a) => t.assetRe.test(String(a.name ?? '')))
      if (!r.tag_name || !asset?.browser_download_url) throw new Error('没有可用的资产')
      return {
        ...t,
        version: String(r.tag_name).replace(/^v/i, ''),
        size: Number(asset.size ?? t.fbSize),
        url: String(asset.browser_download_url),
        fresh: true
      }
    } catch {
      // 这条线路不行，换下一条；全都不行就用兜底值
    }
  }
  return { ...t, version: t.fbVersion, size: t.fbSize, url: t.fbUrl, fresh: false }
}

/** 三个端一次拉完，任何一个失败都不影响其它的显示 */
const CACHE_MS = 5 * 60 * 1000
let cache: { at: number; rows: DlRow[] } | null = null

export async function resolveDownloads(): Promise<DlRow[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.rows
  const rows = await Promise.all(DL_TARGETS.map((t) => one(t)))
  cache = { at: Date.now(), rows }
  return rows
}

export function fmtSize(bytes: number): string {
  if (!bytes) return ''
  const mb = bytes / 1024 / 1024
  return `${mb.toFixed(1)} MB`
}
