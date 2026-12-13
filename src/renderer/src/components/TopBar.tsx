import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { UpdateInfo } from '@shared/types'
import { useStore } from '@/store'
import { Icon } from './Icon'
import { UpdateDialog } from './UpdateDialog'
import { AndroidUpdateDialog } from './AndroidUpdateDialog'

export function TopBar(): JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()
  const info = useStore((s) => s.info)
  const [wd, setWd] = useState('')
  const [updOpen, setUpdOpen] = useState(false)
  /** idle 还没查 / checking 查着 / new 有新版本 / latest 已经最新 / fail 查不到 */
  const [upd, setUpd] = useState<'idle' | 'checking' | 'new' | 'latest' | 'fail'>('idle')
  const [latest, setLatest] = useState('')
  /** 平板端记下整条更新信息，App 内下载要用资产地址 */
  const [updInfo, setUpdInfo] = useState<UpdateInfo | null>(null)
  const [andOpen, setAndOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  /** 平板端：状态直接挂在按钮上，点「有更新版本」在 App 内下载安装 */
  const isAndroid = info?.platform === 'android'

  const check = useCallback(() => {
    setUpd('checking')
    void window.api.update
      .check()
      .then((r) => {
        setUpdInfo(r)
        if (r.hasUpdate) {
          setLatest(r.latest ?? '')
          setUpd('new')
        } else {
          setUpd(r.ok ? 'latest' : 'fail')
        }
      })
      .catch(() => setUpd('fail'))
  }, [])

  // 每次开软件都先查一遍，界面不用点
  useEffect(() => {
    const timer = setTimeout(check, 900)
    return () => clearTimeout(timer)
  }, [check])

  useEffect(() => {
    if (location.pathname === '/search') {
      setWd(new URLSearchParams(location.search).get('wd') ?? '')
    }
  }, [location])

  // / 直接进搜索框
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (typing || e.key !== '/') return
      e.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function submit(): void {
    const q = wd.trim()
    if (!q) return
    navigate(`/search?wd=${encodeURIComponent(q)}`)
  }

  /** 平板：有更新就在 App 内下载安装，其它点一下重新检查；桌面：仍走原来的更新弹窗 */
  function onUpdClick(): void {
    if (!isAndroid) {
      setUpdOpen(true)
      return
    }
    if (upd === 'new' && updInfo) {
      setAndOpen(true)
      return
    }
    if (upd !== 'checking') check()
  }

  return (
    <header className="topbar">
      <div className="search-box">
        <span className="search-icon">
          <Icon name="search" size={15} />
        </span>
        <input
          ref={inputRef}
          value={wd}
          placeholder="搜片名"
          onChange={(e) => setWd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
            if (e.key === 'Escape') {
              setWd('')
              e.currentTarget.blur()
            }
          }}
        />
        <span className="search-kbd">/</span>
      </div>

      <div className="topbar-spacer" />

      <button
        type="button"
        className={`upd-btn${upd === 'new' ? ' is-new' : ''}`}
        title={
          upd === 'new'
            ? `发现新版本${latest ? ` v${latest}` : ''}，点这里更新`
            : upd === 'latest'
              ? `已经是最新版本${info?.version ? ` v${info.version}` : ''}`
              : '检查更新（从 GitHub 查最新版本）'
        }
        onClick={onUpdClick}
      >
        {upd === 'new' ? '有更新版本' : `V${info?.version ?? ''}`}
      </button>

      {updOpen ? (
        <UpdateDialog
          onClose={() => {
            setUpdOpen(false)
          }}
        />
      ) : null}

      {andOpen && updInfo ? (
        <AndroidUpdateDialog
          info={updInfo}
          onClose={() => {
            setAndOpen(false)
          }}
        />
      ) : null}
    </header>
  )
}
