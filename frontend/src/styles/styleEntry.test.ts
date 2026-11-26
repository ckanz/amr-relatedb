import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesDirectory = fileURLToPath(new URL('.', import.meta.url))
const styleEntryPath = fileURLToPath(new URL('./index.css', import.meta.url))
const expectedImports = [
  'shared.css',
  'shell.css',
  'sidebar.css',
  'atlas.css',
  'canvas.css',
  'overlays.css',
  'inspector.css',
  'responsive.css',
]

describe('shared style entry', () => {
  it('imports every feature stylesheet in explicit cascade order', () => {
    const entry = readFileSync(styleEntryPath, 'utf8')
    const imports = Array.from(entry.matchAll(/@import\s+['"]\.\/(.+?)['"];/g), (match) => match[1])
    const stylesheets = readdirSync(stylesDirectory)
      .filter((file) => file.endsWith('.css') && file !== 'index.css')
      .sort()

    expect(imports).toEqual(expectedImports)
    expect([...imports].sort()).toEqual(stylesheets)
  })

  it('keeps the view switcher fixed and the mobile inspector inside the viewport', () => {
    const shell = readFileSync(new URL('./shell.css', import.meta.url), 'utf8')
    const responsive = readFileSync(new URL('./responsive.css', import.meta.url), 'utf8')

    expect(shell).toMatch(
      /\.top-nav-view-switcher\s*\{[^}]*overflow:\s*clip;/,
    )
    expect(responsive).toMatch(
      /@media \(max-width: 45rem\)[\s\S]*?\.inspector-drawer\s*\{[\s\S]*?min-width:\s*0 !important;/,
    )
  })

  it('replaces App.css and is shared by the standalone app and MCP widget', () => {
    expect(existsSync(new URL('../App.css', import.meta.url))).toBe(false)

    for (const entry of ['../App.tsx', '../mcp-widget.tsx']) {
      const source = readFileSync(new URL(entry, import.meta.url), 'utf8')
      expect(source).toContain("import './styles/index.css'")
      expect(source).not.toContain("import './App.css'")
    }
  })
})
