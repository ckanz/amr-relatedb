import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as ts from 'typescript'

const targetFiles = [
  ...['db', 'hooks', 'graph'].flatMap((directory) =>
    readdirSync(new URL(`./${directory}/`, import.meta.url), {
      recursive: true,
      encoding: 'utf8',
    })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .map((file) => `${directory}/${file}`),
  ),
  'components/inspectorHelpers.ts',
  'queryPresets.ts',
  'hydrationTiming.ts',
  'theme.ts',
  'types/inspector.ts',
]

function isExported(statement: ts.Statement): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ===
      true
  )
}

function hasJsDoc(statement: ts.Statement): boolean {
  return ts.getJSDocCommentsAndTags(statement).some(ts.isJSDoc)
}

function hasTrivialExportAllowance(statement: ts.Statement, source: ts.SourceFile): boolean {
  return (ts.getLeadingCommentRanges(source.text, statement.pos) ?? []).some((range) =>
    /doc:allow-trivial\s+--\s+\S/.test(source.text.slice(range.pos, range.end)),
  )
}

describe('public API documentation', () => {
  it.each(targetFiles)('%s documents every export or explicitly allows a trivial export', (file) => {
    const source = ts.createSourceFile(
      file,
      readFileSync(new URL(`./${file}`, import.meta.url), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const exportedStatements = source.statements.filter(isExported)
    const undocumented = exportedStatements.filter((statement) => {
      if (ts.isFunctionDeclaration(statement) && statement.body !== undefined) {
        const documentedOverload = source.statements.some(
          (candidate) =>
            ts.isFunctionDeclaration(candidate) &&
            candidate.body === undefined &&
            candidate.name?.text === statement.name?.text &&
            hasJsDoc(candidate),
        )
        if (documentedOverload) return false
      }

      return !hasJsDoc(statement) && !hasTrivialExportAllowance(statement, source)
    })

    expect(exportedStatements.length).toBeGreaterThan(0)
    expect(
      undocumented.map((statement) => {
        const { line } = source.getLineAndCharacterOfPosition(statement.getStart(source))
        return `${file}:${line + 1} ${ts.SyntaxKind[statement.kind]}`
      }),
    ).toEqual([])
  })
})
