// Bridge from the desktop app's preload script (apps/desktop/preload.cjs, ADR-034). Absent in a browser.
interface AsmUpdateStatus {
  state: 'disabled' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error';
  autoUpdate: boolean;
  /** Version found (available, downloading, ready). */
  version: string | null;
  percent: number | null;
  error: string | null;
  lastChecked: number | null;
  current: string;
}

interface AsmDesktopBridge {
  info(): Promise<{ version: string; packaged: boolean }>;
  getAutoStart(): Promise<boolean>;
  setAutoStart(on: boolean): Promise<boolean>;
  updateStatus(): Promise<AsmUpdateStatus>;
  checkForUpdate(): Promise<AsmUpdateStatus>;
  downloadUpdate(): Promise<AsmUpdateStatus>;
  installUpdate(): Promise<void>;
  setAutoUpdate(on: boolean): Promise<AsmUpdateStatus>;
  onUpdate(callback: (status: AsmUpdateStatus) => void): () => void;
}

interface Window {
  asmDesktop?: AsmDesktopBridge;
}
