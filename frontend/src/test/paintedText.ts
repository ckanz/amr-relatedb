import { BACKDROP_SUBTITLE_SEPARATOR } from '../graph/pathogenBackdrop'

/**
 * Joins recorded `fillText` calls into painted lines. Coloured subtitles are painted as
 * segments joined by {@link BACKDROP_SUBTITLE_SEPARATOR} pieces on one baseline, so a call
 * is merged into the previous line only when both share a `y` coordinate and one of them
 * is a separator. Separate labels that happen to share a baseline stay separate lines.
 */
export function paintedLines(calls: ReadonlyArray<ReadonlyArray<unknown>>): string[] {
  const lines: Array<{ text: string; y: unknown; last: string }> = []
  for (const [rawText, , y] of calls) {
    const text = String(rawText)
    const previous = lines.at(-1)
    const continuesSubtitle =
      previous !== undefined &&
      previous.y === y &&
      (text === BACKDROP_SUBTITLE_SEPARATOR || previous.last === BACKDROP_SUBTITLE_SEPARATOR)
    if (continuesSubtitle) {
      previous.text += text
      previous.last = text
    } else {
      lines.push({ text, y, last: text })
    }
  }
  return lines.map((line) => line.text)
}
