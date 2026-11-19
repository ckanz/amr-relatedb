#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = 4173
const baseUrl = `http://127.0.0.1:${port}/`
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js')

if (!existsSync(viteBin)) {
  console.error(`Cannot find Vite at ${viteBin}. Run npm install first.`)
  process.exit(1)
}

async function waitForServer(server, getOutput) {
  const deadline = Date.now() + 30_000

  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(
        `vite preview exited before becoming ready (code ${server.exitCode}).\n${getOutput()}`,
      )
    }

    try {
      const response = await fetch(baseUrl)
      if (response.ok) {
        return
      }
    } catch {
      // The preview server is still starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  throw new Error(`Timed out waiting for vite preview at ${baseUrl}`)
}

async function runSmoke() {
  const smokePath = path.join(rootDir, 'scripts', 'smoke-static.mjs')
  const child = spawn(process.execPath, [smokePath, baseUrl], {
    cwd: rootDir,
    stdio: 'inherit',
  })

  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code, signal) => resolve(signal ? 1 : (code ?? 1)))
  })

  if (exitCode !== 0) {
    throw new Error(`smoke-static.mjs failed with exit code ${exitCode}`)
  }
}

async function stopServer(server) {
  if (server.exitCode !== null) {
    return
  }

  server.kill('SIGTERM')
  const stopped = await Promise.race([
    new Promise((resolve) => server.once('exit', () => resolve(true))),
    new Promise((resolve) => setTimeout(() => resolve(false), 5_000)),
  ])

  if (!stopped && server.exitCode === null) {
    server.kill('SIGKILL')
  }
}

async function main() {
  const server = spawn(
    process.execPath,
    [
      viteBin,
      'preview',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )

  let serverOutput = ''
  server.stdout.on('data', (chunk) => {
    serverOutput += chunk
    process.stdout.write(chunk)
  })
  server.stderr.on('data', (chunk) => {
    serverOutput += chunk
    process.stderr.write(chunk)
  })

  try {
    await waitForServer(server, () => serverOutput)
    await runSmoke()
    console.log(`Smoke preview passed at ${baseUrl}`)
  } finally {
    await stopServer(server)
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`\nSmoke preview failed: ${message}`)
  process.exitCode = 1
})
