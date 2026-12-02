#!/usr/bin/env -S deno run --allow-read --allow-net=api.jsr.io
/**
 * Compare the status column of `docs/reference/languages.md` with JSR:
 * `deno task check-languages`.
 *
 * Run it after a Publish workflow run that releases a `lang-*` or `gen-*`
 * package, and in each pull request that edits the page. It reads the JSR
 * scope listing over the network, so CI does not run it: verify-docs checks
 * the form of the page without the network.
 *
 * Exit 1 when the page and JSR disagree. Each line names the package and the
 * version JSR has, so the fix is an edit of that row and of the README link
 * in its language section.
 */
import { dirname, fromFileUrl, join } from '@std/path'
import { compareWithJsr, countInReview, type JsrPackage, LANGUAGES_PAGE, readLanguagePage } from './languages.ts'

const LISTING_URL = 'https://api.jsr.io/scopes/skmtc/packages?limit=100'

type Listing = {
  items: JsrPackage[]
  total: number
}

const isJsrPackage = (value: unknown): value is JsrPackage =>
  typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string' &&
  'latestVersion' in value && (value.latestVersion === null || typeof value.latestVersion === 'string')

const isListing = (value: unknown): value is Listing =>
  typeof value === 'object' && value !== null && 'items' in value && Array.isArray(value.items) &&
  value.items.every(isJsrPackage) && 'total' in value && typeof value.total === 'number'

const readListing = async (): Promise<JsrPackage[]> => {
  const response = await fetch(LISTING_URL)
  const body: unknown = await response.json()

  if (!response.ok || !isListing(body)) {
    throw new Error(`${LISTING_URL} gave ${response.status} and no package listing`)
  }

  if (body.total > body.items.length) {
    throw new Error(`JSR has ${body.total} packages in @skmtc and the listing has ${body.items.length}`)
  }

  return body.items
}

const pagePath = join(dirname(fromFileUrl(import.meta.url)), '..', 'docs', LANGUAGES_PAGE)
const page = readLanguagePage({ text: await Deno.readTextFile(pagePath) })
const problems = compareWithJsr({ page, listing: await readListing() })

if (problems.length > 0) {
  console.error(`languages: docs/${LANGUAGES_PAGE} and JSR disagree:`)
  problems.forEach(problem => console.error(`  ${problem}`))
  Deno.exit(1)
}

console.log(`languages: docs/${LANGUAGES_PAGE} agrees with JSR (${countInReview(page)} packages in review)`)
