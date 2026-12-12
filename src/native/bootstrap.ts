import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { App as CapApp } from '@capacitor/app'
import { bootStores } from './stores'
import { seedPreset } from './service'
import { buildApi } from './api'
import { setImmersive } from './shell'

let booted = false

async function setupNative(): Promise<void> {
  // 深色底 → 状态栏用浅色图标（Style.Light 才是"深底配白图标"）
  try {
    await StatusBar.setOverlaysWebView({ overlay: true })
    await StatusBar.setStyle({ style: Style.Light })
  } catch (err) {
    console.warn('[native] 状态栏设置失败', err)
  }
  // 系统返回键：交给页面自己处理（P3 接路由后退），这里先只兜住「首页不退出」
  try {
    CapApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) window.history.back()
      else CapApp.exitApp()
    })
  } catch {
    /* 插件缺失不影响主流程 */
  }
  // 渲染层（Player 页）通过这个桥切换系统栏显隐：播放时收起，退出播放恢复
  ;(window as unknown as { __setImmersive: (on: boolean) => void }).__setImmersive = (on) => {
    void setImmersive(on)
  }
  // 安全区自检：看原生有没有把系统栏高度传进来（排查任务栏遮挡时用）
  window.setTimeout(() => {
    const css = getComputedStyle(document.documentElement)
    console.log(
      `[inset] top=${css.getPropertyValue('--inset-top').trim()} bottom=${css.getPropertyValue('--inset-bottom').trim()} left=${css.getPropertyValue('--inset-left').trim()} right=${css.getPropertyValue('--inset-right').trim()}`
    )
  }, 3000)
}

/** 必须先 await 它，再渲染 React */
export async function bootstrap(): Promise<void> {
  if (booted) return
  booted = true
  await bootStores()
  seedPreset()
  ;(window as unknown as { api: Window['api'] }).api = buildApi()
  if (Capacitor.isNativePlatform()) await setupNative()
}
