import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { initSync } from '@relate/relate-wasm'

const require = createRequire(import.meta.url)

export function initRelateNode(): void {
  const wasmPath = require.resolve('@relate/relate-wasm/relate_bg.wasm')
  initSync({ module: readFileSync(wasmPath) })
}
