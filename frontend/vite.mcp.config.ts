import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

/**
 * NVL declares its hierarchical SharedWorker with `new URL(...)`, which makes
 * Vite emit a separate worker chunk even though GraphCanvas disables workers.
 * The MCP bundle uses NVL's existing synchronous fallback instead, so no
 * external worker URL or asset survives the single-file build.
 */
function synchronousNvlHierarchy(): Plugin {
  const workerFactorySuffix =
    '/@neo4j-nvl/layout-workers/lib/hierarchical-layout/workerFactory.mjs'

  return {
    name: 'mcp-synchronous-nvl-hierarchy',
    enforce: 'pre',
    transform(_code, id) {
      if (!id.split('?', 1)[0].endsWith(workerFactorySuffix)) {
        return null
      }

      return {
        code: `
          import { hierarchicalLayoutFallbackWorker } from './HierarchicalLayout.fallback.js';
          export const createHierarchicalLayoutWorker = () => hierarchicalLayoutFallbackWorker;
        `,
        map: null,
      }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), synchronousNvlHierarchy(), viteSingleFile()],
  publicDir: false,
  build: {
    outDir: 'dist-mcp',
    emptyOutDir: true,
    rollupOptions: {
      input: 'mcp-widget.html',
    },
  },
})
