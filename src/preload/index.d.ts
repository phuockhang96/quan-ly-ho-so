import type { DesktopApi } from '@shared/types'

export interface RendererDesktopApi extends DesktopApi {
  getPathForFile: (file: File) => string
}

declare global {
  interface Window {
    api: RendererDesktopApi
  }
}
