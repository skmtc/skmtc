import { describe, expect, it } from 'vitest'
import { toUnderline } from '@/underline'

/**
 * What is underlined for a value that starts at `|` in `marked` and ends
 * `endLine` lines further down.
 */
const underlined = (marked: string, endLine = 3) => {
  const character = marked.indexOf('|')
  const lineText = marked.replace('|', '')
  const { start, end } = toUnderline({
    range: { start: { line: 5, character }, end: { line: 5 + endLine, character: character + 400 } },
    lineText
  })
  expect([start.line, end.line]).toEqual([5, 5])
  return lineText.slice(start.character, end.character)
}

describe('toUnderline', () => {
  it('keeps a range that is short and on one line', () => {
    const range = { start: { line: 1, character: 7 }, end: { line: 1, character: 39 } }
    expect(toUnderline({ range, lineText: '$self: https://example.com/api#fragment' })).toEqual(range)
  })

  it('puts a long value under its key', () => {
    expect(underlined('    get:|')).toBe('get')
    expect(underlined('  "get":| {')).toBe('"get"')
    expect(underlined('  "get" :| {')).toBe('"get"')
    expect(underlined("  'a b':|")).toBe("'a b'")
    expect(underlined('"a\\"b":| {')).toBe('"a\\"b"')
  })

  it('keeps the braces and spaces of a plain YAML key', () => {
    expect(underlined('  /pets/{id}:|')).toBe('/pets/{id}')
    expect(underlined('  /pets/{id},{other}:|')).toBe('/pets/{id},{other}')
    expect(underlined('  my key:|')).toBe('my key')
  })

  it('leaves out list dashes and earlier entries of a flow collection', () => {
    expect(underlined('  - name:|')).toBe('name')
    expect(underlined('  - - name:|')).toBe('name')
    expect(underlined('  a: { b: 1, schema:| {')).toBe('schema')
  })

  it('puts a long value without a key under its first line', () => {
    expect(underlined('  - |name: limit   ')).toBe('name: limit')
  })

  it('finds the key in a minified document without reading all of its line', () => {
    const before = '{"a":"b:\\"c","d":[1,2],'.repeat(50_000)
    const started = performance.now()
    expect(underlined(`${before}"paths":|{"/a":{}}`, 0)).toBe('"paths"')
    expect(performance.now() - started).toBeLessThan(50)
  })

  it('limits the underline of a long value on one line', () => {
    expect(underlined(`[|{"a":${'1'.repeat(5000)}}]`, 0)).toHaveLength(120)
  })

  it('starts at the line for an empty item, which Spectral places before it', () => {
    const range = { start: { line: 1, character: -1 }, end: { line: 1, character: 2 } }
    expect(toUnderline({ range, lineText: '[,]' }).start.character).toBe(0)
  })
})
