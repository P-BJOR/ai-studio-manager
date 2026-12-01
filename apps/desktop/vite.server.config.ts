import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * Bundles the server (TypeScript, workspace packages and npm dependencies) into one ESM file for the
 * desktop app (ADR-034), so the installed app needs neither the repository nor a system Node.
 * Node built-ins stay external; Electron's Node 24 runs the result.
 */
const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  root,
  logLevel: 'warn',
  build: {
    ssr: fileURLToPath(new URL('../server/src/main.ts', import.meta.url)),
    outDir: fileURLToPath(new URL('./build/server', import.meta.url)),
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: { format: 'es', entryFileNames: 'server.mjs', codeSplitting: false },
    },
  },
  ssr: { noExternal: true, target: 'node' },
});
