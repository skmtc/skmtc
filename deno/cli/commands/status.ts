import { printJsonResult } from '@/lib/project-config.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { Manager } from '@/lib/manager.ts'
import { failWithRecipe, resolveOutputFormat } from '@/lib/strict-mode.ts'
import { statusHeadless, type StatusHeadlessResult } from '@/lib/status-headless.ts'

type RenderStatusArgs = {
  projectName: string | undefined
  jsonFlag?: boolean
  checkFlag?: boolean
  verboseFlag?: boolean
  // Optional dependency for testing.
  skmtcRoot?: SkmtcRoot
}

/**
 * `status` never writes generated files. It classifies every
 * generated file the project's manifest records against the generated
 * lock (clean / modified / missing / unverified, plus orphaned files
 * spared from pruning). It rebuilds the project's `bundle.js`, resolves
 * the schema and renders fresh content on demand to disambiguate a
 * formatter-config change from a hand edit, degrading to lock-hash-only
 * comparison when the bundle can't be built or the schema can't be
 * reached — safe to run any time, including CI, offline or
 * before a project has ever been generated. Like `clean` and `doctor`
 * it has no Ink variant — headless text or `--json` only. `--check`
 * turns a dirty status (modified or orphaned files) into exit 1 for
 * CI gates.
 */
export const renderStatus = async ({
  projectName,
  jsonFlag,
  checkFlag,
  verboseFlag,
  skmtcRoot: providedSkmtcRoot
}: RenderStatusArgs) => {
  if (projectName === undefined) {
    return failWithRecipe({
      command: 'status',
      arg: '<project>',
      usage: 'skmtc status <project>',
      example: 'skmtc status my-api',
      discover: 'ls .skmtc/  (list existing projects)'
    })
  }

  const skmtcRoot = providedSkmtcRoot ?? (await SkmtcRoot.open(new Manager()))

  const project = skmtcRoot.lookupProject(projectName)

  if (project === undefined) {
    return failWithRecipe({
      command: 'status',
      arg: '<project>',
      usage: 'skmtc status <project>',
      example: 'skmtc status my-api',
      discover: 'ls .skmtc/  (list existing projects)'
    })
  }

  const result = await statusHeadless({
    projectName,
    clientSettings: project.clientJson.contents?.settings,
    schemaSourceString: project.clientJson.contents?.source,
    overlays: project.clientJson.overlays,
    stackUrl: project.clientJson.contents?.serverUrl
  })

  printStatusResult(result, {
    format: resolveOutputFormat({ jsonFlag }),
    verbose: verboseFlag ?? false
  })

  await skmtcRoot.manager.cleanup()

  Deno.exit(checkFlag && !result.clean ? 1 : 0)
}

type PrintStatusResultOptions = {
  format: 'text' | 'json'
  verbose: boolean
}

export const printStatusResult = (
  result: StatusHeadlessResult,
  { format, verbose }: PrintStatusResultOptions
): void => {
  switch (format) {
    case 'json': {
      // JSON always carries the full lists; `--verbose` only affects text.
      printJsonResult(result)
      return
    }
    case 'text': {
      if (result.noManifest) {
        console.log(
          `No status for "${result.projectName}" — no manifest found ` +
            `(project has not been generated, or the manifest is unreadable).`
        )
        return
      }

      const { counts } = result

      const ejectedSegment = counts.ejected > 0 ? `, ${counts.ejected} ejected` : ''

      console.log(
        `${result.files.length} generated file(s) in "${result.projectName}": ` +
          `${counts.clean} clean, ${counts.modified} modified, ` +
          `${counts.missing} missing, ${counts.unverified} unverified${ejectedSegment}.`
      )

      const listed = result.files.filter(({ status, ejection }) =>
        verbose ? true : status === 'modified' || (ejection && ejection.state !== 'owned')
      )

      for (const { path, status, ejection } of listed) {
        console.log(`  ${toStatusGlyph(status)} ${path}${toEjectionNote(ejection)}`)
      }

      if (counts.modified > 0) {
        console.log(
          `\nModified files carry manual edits — \`generate\` will leave them untouched. ` +
            `Move lasting changes into enrichments or hand-written modules, or revert to resume generation.`
        )
      }

      if (result.staleEjections.length > 0) {
        console.log(
          `\n${result.staleEjections.length} ejected file(s) no longer produced by any ` +
            `generator (the schema item was removed or renamed; the files stay yours):`
        )
        for (const path of result.staleEjections) {
          console.log(`  E ${path}`)
        }
      }

      if (result.orphaned.length > 0) {
        console.log(
          `\n${result.orphaned.length} orphaned file(s) — edited, and no longer produced by any generator:`
        )
        for (const path of result.orphaned) {
          console.log(`  ! ${path}`)
        }
      }

      if (counts.unverified > 0) {
        console.log(
          `\nUnverified files predate edit detection — run \`skmtc generate\` once to seed the lock.`
        )
      }

      return
    }
    default: {
      const _exhaustive: never = format
      throw new Error(`Unhandled output format: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

const toEjectionNote = (ejection: StatusHeadlessResult['files'][number]['ejection']): string => {
  if (!ejection) {
    return ''
  }

  switch (ejection.state) {
    case 'owned':
      return ''
    case 're-adoptable':
      return ' (matches generated output — remove it from settings.ejected to resume generation)'
    case 'stale':
      return ' (no longer produced by any generator)'
    default: {
      const _exhaustive: never = ejection.state
      throw new Error(`Unhandled ejection state: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

const toStatusGlyph = (
  status: 'clean' | 'modified' | 'missing' | 'unverified' | 'ejected'
): string => {
  switch (status) {
    case 'clean':
      return '✓'
    case 'modified':
      return 'M'
    case 'missing':
      return '?'
    case 'unverified':
      return '~'
    case 'ejected':
      return 'E'
    default: {
      const _exhaustive: never = status
      throw new Error(`Unhandled status: ${JSON.stringify(_exhaustive)}`)
    }
  }
}
