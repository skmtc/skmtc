/** Formats the text of one file. It throws when it cannot read the text. */
export type FormatText = (path: string, content: string) => string

/** The formatter of one output language. */
export type LanguageFormatter = {
  /** The file extensions it formats, each with its dot: `['.go']`. */
  extensions: readonly string[]
  /** Loads the formatter. Called when a run has a file of the language, one time. */
  load: () => Promise<FormatText>
}

/** File texts by path. */
export type FilesByPath = Record<string, string>

/** Something that was not formatted. The unformatted text stays in use. */
export type FormatWarning = {
  /** The file. Absent when the message is about more than one file. */
  path?: string | undefined
  message: string
}

/** What a {@link Formatter} gives back. */
export type FormattedFiles = {
  /** Only the files that formatting changed. */
  files: FilesByPath
  warnings: FormatWarning[]
}

/** Formats the files of a run, in this process or in another one. */
export type Formatter = (files: FilesByPath) => Promise<FormattedFiles>
