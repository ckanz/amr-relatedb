import { describe, expect, it } from 'vitest'
import { paintedLines } from '../paintedText'

describe('paintedLines', () => {
  it('joins coloured subtitle segments painted on one baseline', () => {
    expect(
      paintedLines([
        ['Klebsiella pneumoniae', 0, 10],
        ['Priority', -50, 40],
        [' · ', -10, 40],
        ['2 genes', 0, 40],
      ]),
    ).toEqual(['Klebsiella pneumoniae', 'Priority · 2 genes'])
  })

  it('keeps separate labels that share a baseline apart', () => {
    expect(
      paintedLines([
        ['Klebsiella pneumoniae', -380, 0],
        ['Escherichia coli', 380, 0],
      ]),
    ).toEqual(['Klebsiella pneumoniae', 'Escherichia coli'])
  })
})
