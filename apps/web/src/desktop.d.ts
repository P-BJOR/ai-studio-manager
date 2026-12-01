// Bridge from the desktop app's preload script (apps/desktop/preload.cjs, ADR-034). Absent in a browser.
interface AsmDesktopBridge {
  info(): Promise<{ version: string; packaged: boolean }>;
  getAutoStart(): Promise<boolean>;
  setAutoStart(on: boolean): Promise<boolean>;
}

interface Window {
  asmDesktop?: AsmDesktopBridge;
}
