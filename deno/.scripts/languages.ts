/**
 * The tables of `docs/reference/languages.md`, and the checks that keep them
 * true.
 *
 * The page is the one place the list is written. It has two tables: the
 * language packages, and the generators. The last cell of each row is the
 * status of the package, in one of three forms:
 *
 *   released [0.2.43](https://jsr.io/@skmtc/gen-typescript@0.2.43)
 *   in review [skmtc-generators#227](https://github.com/skmtc/skmtc-generators/pull/227)
 *   not released
 *
 * verify-docs runs `findPageProblems`, with no network: each status has one
 * of the three forms, each language has a section, and each section links the
 * README of each of its packages on JSR when the package is released and on
 * GitHub when it is not.
 *
 * `deno task check-languages` runs `compareWithJsr` against the JSR scope
 * listing. That is a network read, so it is not in CI.
 */

export type Status =
  | { kind: 'released'; version: string }
  | { kind: 'in-review'; url: string }
  | { kind: 'not-released' }

export type PackageRow = {
  /** The package name without the scope, such as `gen-zod`. */
  name: string
  language: string
  status: Status
}

export type LanguagePage = {
  packages: PackageRow[]
  generators: PackageRow[]
  /** The links of each `### <Language>` section, by language. */
  sections: Map<string, string[]>
  /** The package names in the section of packages that are not in the tables. */
  others: string[]
}

export type JsrPackage = {
  name: string
  latestVersion: string | null
}

type ReadPageArgs = {
  text: string
}

type SectionArgs = {
  lines: string[]
  heading: string
}

type TableArgs = {
  lines: string[]
  heading: string
  /** The number of cells in a row. */
  width: number
  /** The index of the cell that names the package. */
  packageColumn: number
}

type FindPageProblemsArgs = {
  page: LanguagePage
  /** The language packages in the workspace, such as `lang-go`. */
  workspacePackages: string[]
  /** The `skmtc-lang-*` skills in `docs/skills`. */
  skills: string[]
}

type SectionProblemArgs = {
  page: LanguagePage
  language: string
  skills: string[]
}

type CompareWithJsrArgs = {
  page: LanguagePage
  listing: JsrPackage[]
}

export const LANGUAGES_PAGE = 'reference/languages.md'

const SCOPE = '@skmtc/'

const PACKAGE_CELL = /^`@skmtc\/([a-z0-9-]+)`$/

const RELEASED = /^released \[(\d+\.\d+\.\d+)\]\(https:\/\/jsr\.io\/@skmtc\/([a-z0-9-]+)@(\d+\.\d+\.\d+)\)$/

const IN_REVIEW = /^in review \[(skmtc(?:-generators)?)#(\d+)\]\((https:\/\/github\.com\/skmtc\/[a-z-]+\/pull\/\d+)\)$/

const LINK = /\]\((https?:\/\/[^)\s]+)\)/g

const GITHUB_README = /^https:\/\/github\.com\/skmtc\/[a-z-]+\/blob\/[\w./-]+\/([a-z0-9-]+)\/README\.md$/

const SKILL_URL = 'https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/'

/** The lines from `heading` to the next heading of the same level or higher. */
export const readSection = ({ lines, heading }: SectionArgs): string[] => {
  const start = lines.indexOf(heading)

  if (start === -1) {
    return []
  }

  const level = heading.indexOf(' ')
  const rest = lines.slice(start + 1)
  const end = rest.findIndex(line => /^#+ /.test(line) && line.indexOf(' ') <= level)

  return end === -1 ? rest : rest.slice(0, end)
}

const toCells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(cell => cell.trim())

/** Read a status cell. Throws on a cell that has none of the three forms. */
export const parseStatus = (cell: string, name: string): Status => {
  if (cell === 'not released') {
    return { kind: 'not-released' }
  }

  const released = cell.match(RELEASED)

  if (released) {
    if (released[2] !== name || released[1] !== released[3]) {
      throw new Error(`${name}: the status links ${released[2]}@${released[3]}, not ${name}@${released[1]}`)
    }

    return { kind: 'released', version: released[1] }
  }

  return parseInReview(cell, name)
}

const parseInReview = (cell: string, name: string): Status => {
  const inReview = cell.match(IN_REVIEW)

  if (!inReview || !inReview[3].endsWith(`/${inReview[1]}/pull/${inReview[2]}`)) {
    throw new Error(
      `${name}: the status is \`${cell}\`. Write \`released [x.y.z](https://jsr.io/@skmtc/${name}@x.y.z)\`, ` +
        '`in review [repo#n](pull request URL)` or `not released`'
    )
  }

  return { kind: 'in-review', url: inReview[3] }
}

const toPackageName = (cell: string): string => {
  const match = cell.match(PACKAGE_CELL)

  if (!match) {
    throw new Error(`\`${cell}\` is not a package cell such as \`@skmtc/gen-zod\` in backticks`)
  }

  return match[1]
}

/** The rows of the first table in a section. The first cell is the language, the second the package. */
export const readTable = ({ lines, heading, width, packageColumn }: TableArgs): PackageRow[] => {
  const rows = readSection({ lines, heading })
    .filter(line => line.startsWith('|'))
    .slice(2)
    .map(toCells)

  return rows.map(cells => {
    if (cells.length !== width) {
      throw new Error(`${heading}: a row has ${cells.length} cells, not ${width}: ${cells.join(' | ')}`)
    }

    const name = toPackageName(cells[packageColumn])

    return { name, language: cells[0], status: parseStatus(cells[cells.length - 1], name) }
  })
}

const toLinks = (lines: string[]): string[] => [...lines.join('\n').matchAll(LINK)].map(match => match[1])

const toSections = (lines: string[], languages: string[]): Map<string, string[]> =>
  new Map(
    languages
      .filter(language => lines.includes(`### ${language}`))
      .map(language => [language, toLinks(readSection({ lines, heading: `### ${language}` }))])
  )

/** Read the page. Throws when a table row or a status has the wrong form. */
export const readLanguagePage = ({ text }: ReadPageArgs): LanguagePage => {
  const lines = text.split('\n')
  const packages = readTable({ lines, heading: '## Language packages', width: 3, packageColumn: 1 })
  const generators = readTable({ lines, heading: '## Generators', width: 6, packageColumn: 2 })
  const others = readSection({ lines, heading: '## Packages not in the tables' })
    .flatMap(line => [...line.matchAll(/`@skmtc\/([a-z0-9-]+)`/g)].map(match => match[1]))

  return {
    packages,
    generators,
    sections: toSections(lines, packages.map(row => row.language)),
    others
  }
}

const isPackageInReview = (row: PackageRow): boolean => row.status.kind === 'in-review'

const toReadmeProblem = (row: PackageRow, links: string[]): string | undefined => {
  if (row.status.kind === 'released') {
    return links.includes(`https://jsr.io/${SCOPE}${row.name}`)
      ? undefined
      : `### ${row.language} does not link the README of ${row.name} on JSR: https://jsr.io/${SCOPE}${row.name}`
  }

  const onGitHub = links.some(link => link.match(GITHUB_README)?.[1] === row.name)

  return onGitHub ? undefined : `### ${row.language} does not link the README of ${row.name} on GitHub`
}

const toSkillProblem = ({ page, language, skills }: SectionProblemArgs): string | undefined => {
  const links = page.sections.get(language) ?? []
  const langPackage = page.packages.find(row => row.language === language)
  const skill = `skmtc-lang-${langPackage?.name.replace(/^lang-/, '')}`
  const skillUrl = `${SKILL_URL}${skill}/SKILL.md`
  const linked = links.includes(skillUrl)

  if (skills.includes(skill) && !linked) {
    return `### ${language} does not link the skill ${skill}: ${skillUrl}`
  }

  return !skills.includes(skill) && linked ? `### ${language} links ${skill}, which is not in docs/skills` : undefined
}

const toSectionProblems = ({ page, language, skills }: SectionProblemArgs): string[] => {
  const links = page.sections.get(language)

  if (links === undefined) {
    return [`${language} has no \`### ${language}\` section`]
  }

  const rows = [...page.packages, ...page.generators].filter(row => row.language === language)
  const problems = rows.map(row => toReadmeProblem(row, links))

  return [...problems, toSkillProblem({ page, language, skills })].filter(problem => problem !== undefined)
}

const toTableProblems = ({ page, workspacePackages }: FindPageProblemsArgs): string[] => {
  const names = page.packages.map(row => row.name)
  const missing = workspacePackages
    .filter(name => !names.includes(name))
    .map(name => `${name} is in the workspace and not in the table of language packages`)
  const languages = page.generators
    .filter(row => !page.packages.some(pkg => pkg.language === row.language))
    .map(row => `${row.name} has the language ${row.language}, which has no language package row`)

  return [...missing, ...languages]
}

/** What is wrong with the page, without the network. An empty list when nothing is. */
export const findPageProblems = (args: FindPageProblemsArgs): string[] => {
  const { page, skills } = args
  const sections = page.packages.flatMap(row => toSectionProblems({ page, language: row.language, skills }))

  return [...toTableProblems(args), ...sections]
}

const describeStatus = (status: Status): string => {
  if (status.kind === 'released') {
    return `released ${status.version}`
  }

  return status.kind === 'in-review' ? `in review (${status.url})` : 'not released'
}

const toJsrProblem = (row: PackageRow, latest: string | null): string | undefined => {
  if (latest === null) {
    return row.status.kind === 'released' ? `${row.name}: the page says released, and JSR has no version` : undefined
  }

  if (row.status.kind === 'released' && row.status.version === latest) {
    return undefined
  }

  return `${row.name}: JSR has ${latest}, and the page says ${describeStatus(row.status)}`
}

const isLanguagePackage = (name: string): boolean => /^(gen|lang)-/.test(name)

/** Where the page and the JSR scope listing disagree. An empty list when they agree. */
export const compareWithJsr = ({ page, listing }: CompareWithJsrArgs): string[] => {
  const latest = new Map(listing.map(item => [item.name, item.latestVersion]))
  const rows = [...page.packages, ...page.generators]
  const statusProblems = rows.map(row => toJsrProblem(row, latest.get(row.name) ?? null))
  const listed = new Set([...rows.map(row => row.name), ...page.others])
  const unlisted = listing
    .filter(item => item.latestVersion !== null && isLanguagePackage(item.name) && !listed.has(item.name))
    .map(item => `${item.name}: JSR has ${item.latestVersion}, and the page does not name it`)

  return [...statusProblems.filter(problem => problem !== undefined), ...unlisted]
}

/** The rows still in review, for the report of the network check. */
export const countInReview = (page: LanguagePage): number =>
  [...page.packages, ...page.generators].filter(isPackageInReview).length
