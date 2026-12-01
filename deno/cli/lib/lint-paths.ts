/**
 * Paths for the linter. It joins the path of a `$ref` or of `extends` to the
 * path of its file on `/` only, and reads a name before a colon as a URL
 * scheme. A Windows path (`C:\specs\api.yaml`) has neither a `/` nor a
 * leading one, so `parts/pet.yaml` beside it would become `/parts/pet.yaml`.
 *
 * So the linter gets the path as a file URL has it (`/C:/specs/api.yaml`),
 * as the VS Code extension gives it, and the paths it answers with become
 * Windows paths again. On other systems both functions change nothing.
 */

const isWindows = Deno.build.os === 'windows'

/** A path of this system as the linter reads it. '' stays '': no file is followed. */
export const toLinterPath = (path: string, windows = isWindows): string => {
  if (!windows || path === '') {
    return path
  }

  const slashed = path.replaceAll('\\', '/')

  return /^[A-Za-z]:\//.test(slashed) ? `/${slashed}` : slashed
}

/** A path from the linter as this system reads it. */
export const fromLinterPath = (path: string, windows = isWindows): string => {
  if (!windows) {
    return path
  }

  return path.replace(/^\/(?=[A-Za-z]:\/)/, '').replaceAll('/', '\\')
}
