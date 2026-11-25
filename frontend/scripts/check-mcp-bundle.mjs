#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MAX_BYTES = 5 * 1024 * 1024
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(rootDir, 'dist-mcp')
const widgetPath = path.join(distDir, 'mcp-widget.html')

function listFiles(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = path.join(prefix, entry.name)
    return entry.isDirectory()
      ? listFiles(path.join(directory, entry.name), relativePath)
      : [relativePath]
  })
}

function main() {
  if (!statSync(widgetPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Missing MCP widget at ${widgetPath}. Run npm run build:mcp first.`)
  }

  const emittedFiles = listFiles(distDir)
  if (emittedFiles.length !== 1 || emittedFiles[0] !== 'mcp-widget.html') {
    throw new Error(
      `MCP build must emit only mcp-widget.html; found: ${emittedFiles.sort().join(', ')}`,
    )
  }

  const html = readFileSync(widgetPath, 'utf8')
  const forbiddenReferences = [
    'src="/',
    'href="/',
    '/assets/',
    'HierarchicalLayout.worker',
    'amr_seed.json',
    '@relate/relate-wasm',
    'relate_bg.wasm',
  ]
  const foundReferences = forbiddenReferences.filter((reference) => html.includes(reference))
  if (foundReferences.length > 0) {
    throw new Error(`MCP widget contains forbidden references: ${foundReferences.join(', ')}`)
  }

  const size = statSync(widgetPath).size
  if (size > MAX_BYTES) {
    throw new Error(
      `MCP widget is ${size.toLocaleString('en-US')} bytes; the limit is ${MAX_BYTES.toLocaleString('en-US')} bytes (5 MiB).`,
    )
  }

  console.log(
    `MCP bundle check passed: one self-contained mcp-widget.html (${size.toLocaleString('en-US')} bytes).`,
  )
}

try {
  main()
} catch (error) {
  console.error(`MCP bundle check failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
