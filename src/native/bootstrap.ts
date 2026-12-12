import { Capacitor } from '@capacitor/core'
import { StatusBar } from '@capacitor/status-bar'
import { ScreenOrientation } from '@capacitor/screen-orientation'
import { App as CapApp } from '@capacitor/app'
import { bootStores } from './stores'
import { seedPreset } from './service'
import { buildApi } from './api'

let booted = false

async function setupNative(): Promise<void> {
  // 平板横屏全屏：隐藏状态栏、锁横屏
  try {
    await StatusBar.setOverlaysWebView({ overlay: true })
    await StatusBar.hide()
  } catch (err) {
    console.warn('[native] 状态栏设置失败', err)
  }
  try {
    await ScreenOrientation.lock({ orientation: 'landscape' })
  } catch (err) {
    console.warn('[native] 横屏锁定失败', err)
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
