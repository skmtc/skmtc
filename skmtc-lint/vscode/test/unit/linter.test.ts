import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Linter, type LintArgs } from '@/linter'
import type { LoadedFile, LintOutcome } from '@/protocol'

const dist = fileURLToPath(new URL('../../dist/', import.meta.url))

const linters: Linter[] = []

const makeLinter = (timeLimitMs = 20_000) => {
  const linter = new Linter({ workerPath: `${dist}lint-worker.cjs`, wasmPath: `${dist}skmtc_lint.wasm`, timeLimitMs })
  linters.push(linter)
  return linter
}

afterEach(() => {
  linters.splice(0).forEach((linter) => linter.dispose())
})

const INFO = 'info: { title: t, version: "1" }\npaths: {}\n'

/** A document with no files. */
const text = (text: string): LintArgs => ({ document: { path: '', text }, load: async () => [] })

/** A backreference keeps this pattern out of the linear-time matcher. */
const ENDLESS = `openapi: 3.0.3
${INFO}components:
  schemas:
    A: { type: string, pattern: '^(a+)+(b)\\2$', example: ${'a'.repeat(60)} }
`

const codes = (outcome: LintOutcome) =>
  outcome.kind === 'results' ? outcome.results.map(({ code }) => code) : outcome.kind

/** A document of files, of which the first is the document itself. */
const files = (all: Record<string, string>, asked: string[] = []): LintArgs => {
  const [[path, text] = ['', '']] = Object.entries(all)
  const load = async (paths: string[]): Promise<LoadedFile[]> => {
    asked.push(...paths)
    return paths.map((path) => {
      const text = all[path]
      return text === undefined ? { path, error: `no ${path}` } : { path, text }
    })
  }
  return { document: { path, text }, load }
}

describe('Linter', () => {
  it('gives the rules a document breaks', async () => {
    const outcome = await makeLinter().lint(text(`openapi: 3.0.3\n${INFO}`))
    expect(codes(outcome)).toEqual(expect.arrayContaining(['info-contact', 'info-description', 'oas3-api-servers']))
  })

  it('stops a document that takes too long, and lints the next one', async () => {
    const linter = makeLinter(1500)
    const endless = linter.lint(text(ENDLESS))
    // The trap: this one waits behind it, and must not be lost with the worker.
    const next = linter.lint(text(`openapi: 3.0.3\n${INFO}`))
    expect(await endless).toEqual({ kind: 'stopped', seconds: 1.5 })
    expect(codes(await next)).toContain('info-contact')
  })

  it('gives each document its own results, in the order they came', async () => {
    const linter = makeLinter()
    const outcomes = await Promise.all([
      linter.lint(text(`openapi: 3.0.3\n${INFO}`)),
      linter.lint(text(`swagger: "2.0"\n${INFO}`)),
      linter.lint(text('kind: Deployment'))
    ])
    expect(outcomes.map(codes)).toEqual([
      expect.arrayContaining(['oas3-api-servers']),
      expect.arrayContaining(['oas2-api-host']),
      ['unrecognized-format']
    ])
  })

  it('says when a document is refused, and lints the next one', async () => {
    const linter = makeLinter()
    const deep = `openapi: 3.0.3\nx-a: ${'['.repeat(5000)}${']'.repeat(5000)}`
    expect(codes(await linter.lint(text(deep)))).toBe('refused')
    expect(codes(await linter.lint(text(`openapi: 3.0.3\n${INFO}`)))).toContain('info-contact')
  })

  it('reports a worker that does not start, rather than wait for ever', async () => {
    const linter = new Linter({ workerPath: `${dist}lint-worker.cjs`, wasmPath: `${dist}missing.wasm`, timeLimitMs: 20_000 })
    linters.push(linter)
    expect(codes(await linter.lint(text(`openapi: 3.0.3\n${INFO}`)))).toBe('crashed')
  })
})

describe('Linter with files', () => {
  const SPLIT = {
    '/p/root.yaml': 'openapi: 3.0.3\ninfo: { title: t, version: "1" }\npaths: { /a: { $ref: ./paths/a.yaml } }\n',
    '/p/paths/a.yaml': 'get: { responses: { "200": { $ref: "../shared/ok.yaml#/ok" } } }\n',
    '/p/shared/ok.yaml': 'ok: { description: ok, content: { a/b: { schema: { type: string }, example: 5 } } }\nunused: { $ref: ./never.yaml }\n'
  }

  it('asks for the files a document is made of, and reports problems in them', async () => {
    const asked: string[] = []
    const outcome = await makeLinter().lint(files(SPLIT, asked))
    expect(asked).toEqual(['/p/paths/a.yaml', '/p/shared/ok.yaml'])
    const found = outcome.kind === 'results' ? outcome.results.map(({ code, source }) => `${source} ${code}`) : []
    expect(found).toContain('/p/paths/a.yaml operation-description')
    expect(found).toContain('/p/shared/ok.yaml oas3-valid-media-example')
  })

  it('reports a file that cannot be read where it is referred to', async () => {
    const { '/p/shared/ok.yaml': _, ...rest } = SPLIT
    const outcome = await makeLinter().lint(files(rest))
    const found = outcome.kind === 'results' ? outcome.results.filter(({ code }) => code === 'invalid-ref') : []
    expect(found).toEqual([expect.objectContaining({ source: '/p/paths/a.yaml', message: 'no /p/shared/ok.yaml' })])
  })

  it('lints with a ruleset, and reports what it does not run', async () => {
    const outcome = await makeLinter().lint({
      ...files({ ...SPLIT, '/p/base.yaml': 'extends: spectral:oas\nrules: { info-contact: "off" }' }),
      ruleset: {
        path: '/p/.spectral.yaml',
        text: 'extends: ./base.yaml\nrules:\n  info-description: hint\n  mine: { given: $, then: { function: truthy } }\n'
      }
    })
    const severities = outcome.kind === 'results' ? outcome.results.map(({ code, severity }) => `${code} ${severity}`) : []
    expect(severities).toContain('info-description 3')
    expect(severities.filter((s) => s.startsWith('info-contact'))).toEqual([])
    expect(outcome).toMatchObject({ ruleset: [{ source: '/p/.spectral.yaml', message: expect.stringContaining('"mine"') }] })
  })

  it('stops a document whose files do not come, and lints the next one', async () => {
    const linter = makeLinter(300)
    const stuck = linter.lint({ ...files(SPLIT), load: () => new Promise(() => {}) })
    const next = linter.lint(files(SPLIT))
    expect(await stuck).toMatchObject({ kind: 'stopped' })
    expect(codes(await next)).toContain('operation-description')
  })
})
