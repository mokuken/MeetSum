import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  IPC,
  type AppSettings,
  type ElectronAPI,
  type ExportRequest,
  type RuntimeInstallProgress,
  type SummarizeProgress,
  type TranscribeProgress
} from '../shared/types'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: ElectronAPI = {
  platform: process.platform,
  appVersion: process.env.npm_package_version ?? '1.0.0',
  getAppVersion: () => ipcRenderer.invoke(IPC.appVersion),

  pickVideo: () => ipcRenderer.invoke(IPC.pickVideo),
  acceptVideo: (filePath: string) => ipcRenderer.invoke(IPC.acceptVideo, filePath),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  openPath: (path: string) => ipcRenderer.invoke(IPC.openPath, path),
  revealPath: (path: string) => ipcRenderer.invoke(IPC.revealPath, path),

  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke(IPC.saveSettings, settings),

  getWhisperStatus: () => ipcRenderer.invoke(IPC.whisperStatus),
  listVulkanDevices: () => ipcRenderer.invoke(IPC.whisperDevices),
  installWhisper: () => ipcRenderer.invoke(IPC.whisperInstall),
  getOpenCodeStatus: () => ipcRenderer.invoke(IPC.opencodeStatus),
  listOpenCodeModels: () => ipcRenderer.invoke(IPC.opencodeModels),
  installOpenCode: () => ipcRenderer.invoke(IPC.opencodeInstall),
  checkOpenCodeAuth: () => ipcRenderer.invoke(IPC.opencodeAuth),
  openOpenCodeTerminal: () => ipcRenderer.invoke(IPC.opencodeTerminal),

  transcribe: (videoPath: string, durationMs: number) => ipcRenderer.invoke(IPC.transcribe, videoPath, durationMs),
  cancelTranscribe: () => ipcRenderer.invoke(IPC.transcribeCancel),

  summarize: (transcript) => ipcRenderer.invoke(IPC.summarize, transcript),
  cancelSummarize: () => ipcRenderer.invoke(IPC.summarizeCancel),
  loadSession: () => ipcRenderer.invoke(IPC.loadSession),
  clearSession: () => ipcRenderer.invoke(IPC.clearSession),
  listSessions: () => ipcRenderer.invoke(IPC.listSessions),
  openSession: (id: string) => ipcRenderer.invoke(IPC.openSession, id),
  deleteSession: (id: string) => ipcRenderer.invoke(IPC.deleteSession, id),

  exportFile: (request: ExportRequest) => ipcRenderer.invoke(IPC.exportFile, request),
  cleanupTemp: () => ipcRenderer.invoke(IPC.cleanupTemp),
  deleteModel: (modelId: string) => ipcRenderer.invoke(IPC.deleteModel, modelId),
  getStorageInfo: () => ipcRenderer.invoke(IPC.storageInfo),
  getOpenCodeRuntimeDir: () => ipcRenderer.invoke(IPC.opencodeRuntimeDir),

  windowMinimize: () => ipcRenderer.invoke(IPC.windowMinimize),
  windowToggleMaximize: () => ipcRenderer.invoke(IPC.windowToggleMaximize),
  windowClose: () => ipcRenderer.invoke(IPC.windowClose),
  windowIsMaximized: () => ipcRenderer.invoke(IPC.windowIsMaximized),
  onWindowMaximized: (callback: (maximized: boolean) => void) =>
    subscribe<boolean>(IPC.windowMaximized, callback),

  onTranscribeProgress: (callback: (progress: TranscribeProgress) => void) =>
    subscribe<TranscribeProgress>(IPC.transcribeProgress, callback),
  onSummarizeProgress: (callback: (progress: SummarizeProgress) => void) =>
    subscribe<SummarizeProgress>(IPC.summarizeProgress, callback),
  onWhisperInstallProgress: (callback: (progress: RuntimeInstallProgress) => void) =>
    subscribe<RuntimeInstallProgress>(IPC.whisperInstallProgress, callback),
  onOpenCodeInstallProgress: (callback: (progress: RuntimeInstallProgress) => void) =>
    subscribe<RuntimeInstallProgress>(IPC.opencodeInstallProgress, callback)
}

contextBridge.exposeInMainWorld('meetsum', api)
