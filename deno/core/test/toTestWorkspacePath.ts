import { normalizeWorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import type { ToWorkspacePath } from '@/types/WorkspacePath.ts'

/**
 * A `toWorkspacePath` for a test that calls a naming static itself. It
 * normalizes the path and adds no suffix, so the test reads the path that
 * the generator wrote.
 */
export const toTestWorkspacePath: ToWorkspacePath = path => normalizeWorkspacePath(path)
