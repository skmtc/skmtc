/**
 * Stand-in base file for the end-to-end test (spec §6.2). A project holds
 * its own copy, adapted from cf's `src/lib`. M2 replaces this stand-in.
 */
import { existsSync, readFileSync } from 'node:fs'
import { InvalidArgumentError } from 'commander'

/** The text of `@path`, or the value itself. */
const toText = (value: string): string => value.startsWith('@') ? readFileSync(value.slice(1), 'utf8') : value

export const parseNumber = (value: string): number => {
  const number = Number(value)

  if (value.trim() === '' || Number.isNaN(number)) {
    throw new InvalidArgumentError('Not a number.')
  }

  return number
}

export const parseInteger = (value: string): number => {
  const number = parseNumber(value)

  if (!Number.isInteger(number)) {
    throw new InvalidArgumentError('Not an integer.')
  }

  return number
}

export const collectStrings = (value: string, previous: string[] | undefined): string[] => [...(previous ?? []), value]

export const collectNumbers = (value: string, previous: number[] | undefined): number[] => [
  ...(previous ?? []),
  parseNumber(value),
]

export const collectIntegers = (value: string, previous: number[] | undefined): number[] => [
  ...(previous ?? []),
  parseInteger(value),
]

export const parseJson = (value: string): unknown => {
  try {
    return JSON.parse(toText(value))
  } catch {
    throw new InvalidArgumentError('Not JSON, or not a JSON file.')
  }
}

/**
 * JSON text, or `@path` to a file of it, for a union with a string member
 * (spec R11). Text that is not JSON is the string itself, so `--since
 * 2019-04-30` sends `"2019-04-30"`. Text that is JSON stays JSON: type `'"5"'` to send the
 * string `5`. A path with no file is a usage error.
 */
export const parseJsonOrText = (value: string): unknown => {
  const text = toTextOrFail(value)

  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** The text of `@path`, or the value itself. A path with no file is a usage error. */
const toTextOrFail = (value: string): string => {
  try {
    return toText(value)
  } catch {
    throw new InvalidArgumentError(`No file at '${value.slice(1)}'.`)
  }
}

export const readFileText = (value: string): string => readFileSync(value.replace(/^@/, ''), 'utf8')

/**
 * A file path for a body property with `format: binary` (spec R19), with or
 * without a leading `@`. The body base file reads the file when it builds the
 * body, so `--dry-run` shows the path. A path that does not exist is a usage
 * error, as cf's `readFileForFlag` treats it.
 */
export const parseFilePath = (value: string): string => {
  const path = value.replace(/^@/, '')

  if (path === '' || !existsSync(path)) {
    throw new InvalidArgumentError(`No file at '${path}'.`)
  }

  return path
}

export const readFileBase64 = (value: string): string => readFileSync(value.replace(/^@/, '')).toString('base64')
