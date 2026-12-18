/**
 * Joins recorded `fillText` calls into painted lines. Coloured subtitles are painted as
 * several segments on the same baseline; calls sharing a `y` coordinate with the
 * previous call are merged so tests can assert on whole lines of text.
 */
export function paintedLines(calls: ReadonlyArray<ReadonlyArray<unknown>>): string[] {
  const lines: Array<{ text: string; y: unknown }> = []
  for (const [text, , y] of calls) {
    const previous = lines.at(-1)
    if (previous !== undefined && previous.y === y) {
      previous.text += String(text)
    } else {
      lines.push({ text: String(text), y })
    }
  }
  return lines.map((line) => line.text)
}
