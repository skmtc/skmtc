#!/usr/bin/env -S deno run --allow-read --allow-env=GITHUB_TOKEN,GH_TOKEN --allow-net=jsr.io,api.jsr.io,api.github.com
/**
 * Compare the status column of `docs/reference/languages.md` with JSR and
 * with GitHub: `deno task check-languages`.
 *
 * - A released row must be on JSR, and a package on JSR must be released.
 *   The check reads each package of the page from its `meta.json` on
 *   jsr.io, which is at most a minute old. A 404 means "not on JSR".
 * - A `gen-*` or `lang-*` package on JSR must be on the page. The check
 *   reads this from the scope listing of api.jsr.io, page by page. That
 *   listing is cached for 4 hours (`cache-control: max-age=14400`), so a
 *   package released in the last 4 hours can be missing from it.
 * - An in-review row must link an open pull request that changes the folder
 *   of that package. A merged package that is not on JSR is `not released`.
 *
 * Run it after a Publish workflow run that releases a `lang-*` or `gen-*`
 * package, after a language pull request merges, and in each pull request
 * that edits the page. It reads the network, so CI does not run it:
 * verify-docs checks the form of the page without the network. Set
 * GITHUB_TOKEN or GH_TOKEN to read GitHub over the higher rate limit.
 *
 * Exit 1 when the page disagrees with JSR or GitHub, or when the page does
 * not read. Each line names the package and what is wrong.
 */
import { dirname, fromFileUrl, join } from '@std/path'
import {
  comparePullRequests,
  compareWithJsr,
  countInReview,
  type InReview,
  type JsrPackage,
  type LanguagePage,
  LANGUAGES_PAGE,
  listPackageNames,
  listPullRequests,
  type PullRequest,
  readLanguagePage
} from './languages.ts'

const LISTING_URL = 'https://api.jsr.io/scopes/skmtc/packages'

/** The most items JSR gives on one page of the listing. */
const LISTING_LIMIT = 100

/** GitHub gives at most 3000 files of a pull request, 100 on each page. */
const MAX_FILE_PAGES = 30

type Listing = {
  items: JsrPackage[]
  total: number
}

type PackageMeta = {
  latest: string | null
}

type GitHubPull = {
  state: string
}

type GitHubFile = {
  filename: string
}

const isJsrPackage = (value: unknown): value is JsrPackage =>
  typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string' &&
  'latestVersion' in value && (value.latestVersion === null || typeof value.latestVersion === 'string')

const isListing = (value: unknown): value is Listing =>
  typeof value === 'object' && value !== null && 'items' in value && Array.isArray(value.items) &&
  value.items.every(isJsrPackage) && 'total' in value && typeof value.total === 'number'

const isPackageMeta = (value: unknown): value is PackageMeta =>
  typeof value === 'object' && value !== null && 'latest' in value &&
  (value.latest === null || typeof value.latest === 'string')

const isGitHubPull =(value: unknown): value is GitHubPull =>
  typeof value === 'object' && value !== null && 'state' in value && typeof value.state === 'string'

const isGitHubFile = (value: unknown): value is GitHubFile =>
  typeof value === 'object' && value !== null && 'filename' in value && typeof value.filename === 'string'

const isGitHubFiles = (value: unknown): value is GitHubFile[] => Array.isArray(value) && value.every(isGitHubFile)

/** The latest version of one package, `null` when JSR has no such package. */
const readVersion = async (name: string): Promise<JsrPackage> => {
  const url = `https://jsr.io/@skmtc/${name}/meta.json`
  const response = await fetch(url)

  if (response.status === 404) {
    await response.body?.cancel()
    return { name, latestVersion: null }
  }

  const body: unknown = response.ok ? await response.json() : await response.text()

  if (!response.ok || !isPackageMeta(body)) {
    throw new Error(`${url} gave ${response.status} and no package version`)
  }

  return { name, latestVersion: body.latest }
}

/** Each package of the scope listing, read page by page. Up to 4 hours behind JSR. */
const readListing = async (page = 1): Promise<JsrPackage[]> => {
  const url = `${LISTING_URL}?limit=${LISTING_LIMIT}&page=${page}`
  const response = await fetch(url)
  const body: unknown = await response.json()

  if (!response.ok || !isListing(body)) {
    throw new Error(`${url} gave ${response.status} and no package listing`)
  }

  const read = (page - 1) * LISTING_LIMIT + body.items.length

  return body.items.length === 0 || read >= body.total ? body.items : [...body.items, ...await readListing(page + 1)]
}

const token = Deno.env.get('GITHUB_TOKEN') ?? Deno.env.get('GH_TOKEN')

const readGitHub = async (url: string): Promise<unknown> => {
  const headers: Record<string, string> = { accept: 'application/vnd.github+json' }

  if (token) {
    headers.authorization = `Bearer ${token}`
  }

  const response = await fetch(url, { headers })
  const body: unknown = await response.json()

  if (!response.ok) {
    throw new Error(`${url} gave ${response.status}: ${JSON.stringify(body)}`)
  }

  return body
}

const readFiles = async (pullApi: string, page = 1): Promise<string[]> => {
  const body = await readGitHub(`${pullApi}/files?per_page=100&page=${page}`)

  if (!isGitHubFiles(body)) {
    throw new Error(`${pullApi}/files gave no list of files`)
  }

  const files = body.map(file => file.filename)

  return files.length < 100 || page >= MAX_FILE_PAGES ? files : [...files, ...await readFiles(pullApi, page + 1)]
}

const readPull = async ({ url, repo, number }: InReview): Promise<PullRequest> => {
  const pullApi = `https://api.github.com/repos/skmtc/${repo}/pulls/${number}`
  const body = await readGitHub(pullApi)

  if (!isGitHubPull(body)) {
    throw new Error(`${pullApi} gave no pull request`)
  }

  return { url, open: body.state === 'open', files: body.state === 'open' ? await readFiles(pullApi) : [] }
}

const readPage = async (): Promise<LanguagePage> => {
  const pagePath = join(dirname(fromFileUrl(import.meta.url)), '..', 'docs', LANGUAGES_PAGE)

  try {
    return readLanguagePage({ text: await Deno.readTextFile(pagePath) })
  } catch (error) {
    console.error(`languages: docs/${LANGUAGES_PAGE} does not read: ${error instanceof Error ? error.message : error}`)
    Deno.exit(1)
  }
}

const page = await readPage()
const pulls = await Promise.all(listPullRequests(page).map(readPull))
const versions = await Promise.all(listPackageNames(page).map(readVersion))
const listing = await readListing()
const problems = [...compareWithJsr({ page, versions, listing }), ...comparePullRequests({ page, pulls })]

if (problems.length > 0) {
  console.error(`languages: docs/${LANGUAGES_PAGE} disagrees with JSR or GitHub:`)
  problems.forEach(problem => console.error(`  ${problem}`))
  Deno.exit(1)
}

console.log(
  `languages: docs/${LANGUAGES_PAGE} agrees with JSR and GitHub ` +
    `(${countInReview(page)} packages in review, in ${pulls.length} open pull requests)`
)
