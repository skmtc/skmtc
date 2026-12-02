// Commands that don't need JSR to do their job are allow-listed here so
// they keep working offline. A new command goes in this set or in
// COMMANDS_THAT_NEED_REGISTRY_CHECK below, and `registry-check.test.ts`
// fails until it is in one of them. `doctor` is a partial exception: its `cli-version-current`
// check asks the registry which CLI version is current,
// `project-package-copies` runs `deno info`, and
// `project-required-generators` runs `deno info` and `deno bundle`,
// which download on a cold cache. All three are bounded and degrade to
// `skipped`, so doctor still reports every other check offline
// (`--offline` skips all three outright).
export const COMMANDS_THAT_SKIP_REGISTRY_CHECK: ReadonlySet<string> = new Set<string>([
  'generate',
  'dev',
  'doctor',
  'agent-context',
  // guide prints text that is part of the binary.
  'guide',
  'clean',
  // status is read-only against the local manifest + lock. Its fresh
  // render builds a bundle outside the project from the locked pins,
  // bounded by a timeout, and degrades when that fails.
  'status',
  // lint reads the documents it is given. The linter is part of the binary.
  'lint',
  // overlay reads the documents and the overlays it is given. The module
  // that applies overlays is part of the binary.
  'overlay',
  // convert reads only the document it is given. The module that converts
  // documents is part of the binary.
  'convert',
  // eject/adopt move files between engine and user ownership — pure
  // local filesystem + config operations.
  'eject',
  'adopt',
  // migrate config and migrate variants rewrite the local config only.
  'migrate',
  // describe builds the project's bundle outside the project from the
  // locked pins, then runs it to read generator capabilities. (generate
  // --debug is covered by 'generate' above — it runs the local worker.ts
  // source.)
  'describe',
  // login/logout/whoami talk to the hub (or just the local filesystem),
  // not the JSR registry.
  'login',
  'logout',
  'whoami',
  // feedback sends a problem or a feature request to the hub.
  'feedback',
  // promote moves a stack's production alias on the hub; it never touches JSR.
  'promote',
  // push/pull move skmtc.config.json to/from the hub; neither touches JSR.
  'push',
  'pull',
  // project fork/rm manage hub projects; they never touch JSR.
  'project',
  // api publish and api link talk to the hub; they never touch JSR.
  'api'
])

// Commands that run the JSR check before they start. Every top-level
// command is in exactly one of the two sets, and
// `registry-check.test.ts` fails when a command is in neither. So a new
// command cannot ship until someone decides whether it works offline.
export const COMMANDS_THAT_NEED_REGISTRY_CHECK: ReadonlySet<string> = new Set<string>([
  // Interactive init lists the published generators to pick from, and
  // the project it creates installs them from JSR.
  'init',
  // create reads the core range of each installed generator from its
  // published deno.json to plan the project's core pin.
  'create',
  // clone downloads the source of a published generator from JSR.
  'clone',
  // install resolves generator versions and their deno.json from JSR.
  'install',
  // Headless list reads only the project's deno.json. The interactive
  // view goes back to the project page, which can lead on to install.
  'list',
  // Headless remove edits only the project's deno.json and config. The
  // interactive view goes back to the project page, which can lead on to
  // install.
  'remove',
  // bundle runs `deno bundle`, which downloads the pinned @skmtc packages
  // on a cold cache.
  'bundle',
  // deploy pins @skmtc/server in the project's deno.json and refreshes
  // deno.lock, which resolves packages from JSR.
  'deploy',
  // publish is the old name of deploy and runs the same code.
  'publish'
])

export const shouldSkipRegistryCheck = (args: readonly string[]): boolean => {
  // `skmtc --version` / `-v` prints a local constant — it must stay
  // instant and work offline, so never gate it behind the JSR check.
  if (args[0] === '--version' || args[0] === '-v') return true
  const firstArg = args.find(arg => !arg.startsWith('-'))
  if (!firstArg) return false
  return COMMANDS_THAT_SKIP_REGISTRY_CHECK.has(firstArg)
}
