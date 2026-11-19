#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

// CARD v4.0.2 seed measured at 8,032,745 bytes raw.
const SEED_MAX_BYTES = 10 * 1024 * 1024
const SEED_WARN_BYTES = 9 * 1024 * 1024
// Reference measurement: 418,949 bytes gzipped; current zlib measurement: 456,240 bytes.
const SEED_GZIP_MAX_BYTES = 1 * 1024 * 1024
// Current Relate WASM asset measured at 7,131,140 bytes raw.
const WASM_MAX_BYTES = 9 * 1024 * 1024
// Current build: 1,632,131 bytes raw and 440,279 bytes gzipped across dist/assets/*.js.
// Adding 25% gives 550,349 bytes, rounded up to the nearest 100 KiB.
const JS_GZIP_MAX_BYTES = 600 * 1024

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.resolve(process.cwd(), process.argv[2] ?? path.join(rootDir, 'dist'))

function readRequired(filePath, label) {
  try {
    return readFileSync(filePath)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Cannot read ${label} at ${filePath}: ${reason}. Run npm run build first.`)
  }
}

function measureFiles(directory, names, label) {
  if (names.length === 0) {
    throw new Error(`No ${label} files found in ${directory}. Run npm run build first.`)
  }

  let rawBytes = 0
  let gzipBytes = 0
  for (const name of names) {
    const content = readRequired(path.join(directory, name), `${label} asset ${name}`)
    rawBytes += content.length
    gzipBytes += gzipSync(content).length
  }
  return { rawBytes, gzipBytes }
}

function formatNumber(value) {
  return value.toLocaleString('en-US')
}

function formatBudget(value) {
  if (value === null) {
    return '—'
  }
  if (value % (1024 * 1024) === 0) {
    return `${value / (1024 * 1024)} MiB`
  }
  return `${value / 1024} KiB`
}

function printTable(measurements) {
  const headers = ['Asset', 'Raw bytes', 'Gzip bytes', 'Raw budget', 'Gzip budget', 'Status']
  const rows = measurements.map((measurement) => [
    measurement.name,
    formatNumber(measurement.rawBytes),
    formatNumber(measurement.gzipBytes),
    formatBudget(measurement.maxRawBytes),
    formatBudget(measurement.maxGzipBytes),
    measurement.status,
  ])
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => row[column].length)),
  )
  const printRow = (row) =>
    console.log(row.map((cell, column) => cell.padEnd(widths[column])).join(' | '))

  printRow(headers)
  console.log(widths.map((width) => '-'.repeat(width)).join('-|-'))
  rows.forEach(printRow)
}

function main() {
  const assetsDir = path.join(distDir, 'assets')
  let assetNames
  try {
    assetNames = readdirSync(assetsDir).sort()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Cannot read build assets at ${assetsDir}: ${reason}. Run npm run build first.`)
  }

  const seed = readRequired(path.join(distDir, 'data', 'amr_seed.json'), 'AMR seed JSON')
  const seedMeasurement = {
    name: 'Seed JSON',
    rawBytes: seed.length,
    gzipBytes: gzipSync(seed).length,
    maxRawBytes: SEED_MAX_BYTES,
    maxGzipBytes: SEED_GZIP_MAX_BYTES,
  }
  const jsMeasurement = {
    name: 'JavaScript (total)',
    ...measureFiles(
      assetsDir,
      assetNames.filter((name) => name.endsWith('.js')),
      'JavaScript',
    ),
    maxRawBytes: null,
    maxGzipBytes: JS_GZIP_MAX_BYTES,
  }
  const wasmMeasurement = {
    name: 'WASM (total)',
    ...measureFiles(
      assetsDir,
      assetNames.filter((name) => name.endsWith('.wasm')),
      'WASM',
    ),
    maxRawBytes: WASM_MAX_BYTES,
    maxGzipBytes: null,
  }

  const measurements = [seedMeasurement, jsMeasurement, wasmMeasurement]
  const failures = []
  for (const measurement of measurements) {
    const rawFailed =
      measurement.maxRawBytes !== null && measurement.rawBytes > measurement.maxRawBytes
    const gzipFailed =
      measurement.maxGzipBytes !== null && measurement.gzipBytes > measurement.maxGzipBytes
    const seedWarning =
      measurement === seedMeasurement && measurement.rawBytes > SEED_WARN_BYTES && !rawFailed
    measurement.status = rawFailed || gzipFailed ? 'FAIL' : seedWarning ? 'WARN' : 'PASS'

    if (rawFailed) {
      failures.push(
        `${measurement.name} raw size ${formatNumber(measurement.rawBytes)} bytes exceeds ${formatNumber(measurement.maxRawBytes)} bytes`,
      )
    }
    if (gzipFailed) {
      failures.push(
        `${measurement.name} gzip size ${formatNumber(measurement.gzipBytes)} bytes exceeds ${formatNumber(measurement.maxGzipBytes)} bytes`,
      )
    }
  }

  console.log(`Size budgets for ${distDir}`)
  printTable(measurements)

  if (seedMeasurement.status === 'WARN') {
    console.warn(
      `Warning: seed raw size exceeds ${formatNumber(SEED_WARN_BYTES)} bytes (warning budget).`,
    )
  }
  if (failures.length > 0) {
    failures.forEach((failure) => console.error(`FAIL: ${failure}`))
    process.exitCode = 1
    return
  }
  console.log('All size budgets passed.')
}

try {
  main()
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Size budget check failed: ${message}`)
  process.exitCode = 1
}
