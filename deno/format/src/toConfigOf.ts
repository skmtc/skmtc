import type { FormatterConfig } from '@skmtc/core/FormatterConfig'
import { globToRegExp } from '@std/path/posix/glob-to-regexp'
import type { LanguageFormatter } from '@/src/types.ts'

export type UnmatchedGlob = { formatter: FormatterConfig['formatter']; glob: string }

/** Gives the config for a file: the first one of its formatter that takes it. */
export type ToConfig = (language: LanguageFormatter, path: string) => FormatterConfig | undefined

export const toConfigOf = (configs: FormatterConfig[]): ToConfig => {
  const items = configs.map(config => ({ config, takes: toTakes(config) }))

  return (language, path) =>
    items.find(({ config, takes }) => config.formatter === language.name && takes(path))?.config
}

/** The `include` globs that match none of the paths, each with its formatter. */
export const toUnmatchedGlobs = (configs: FormatterConfig[], paths: string[]): UnmatchedGlob[] =>
  configs.flatMap(({ formatter, include = [] }) =>
    include
      .filter(glob => {
        const pattern = globToRegExp(glob)
        return !paths.some(path => pattern.test(path))
      })
      .map(glob => ({ formatter, glob }))
  )

const toTakes = ({ include, exclude }: FormatterConfig): (path: string) => boolean => {
  const included = include?.map(glob => globToRegExp(glob))
  const excluded = exclude?.map(glob => globToRegExp(glob)) ?? []

  return path =>
    (included === undefined || included.some(glob => glob.test(path))) &&
    !excluded.some(glob => glob.test(path))
}
