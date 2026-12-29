/**
 * Discriminated union for parse-time issues. Each variant stands on its
 * own — no shared base — so TypeScript narrows cleanly on `level`.
 * `protocol` is always `'oas'`.
 *
 * `cause?: SerializedError` is only present on the error variants.
 * Warnings and `debug` issues are synthesized by the parser with all the
 * information needed for the `message`; errors usually wrap a thrown
 * `Error`, which is stored in `cause` as a {@link SerializedError} so its
 * name, message and stack survive `JSON.stringify`.
 *
 * Three severities: `error` (broken — drives exit status, unless the issue
 * has `leftOut: true`), `warning` (a
 * real deviation that was handled, e.g. a 3.0 schema missing `type`), and
 * `debug` (informational — the parser handled the input gracefully and
 * recorded what it assumed or dropped; spec-legal-but-lossy or
 * dialect-benign cases live here). All three are recorded on the manifest;
 * consumers filter `debug` out of the default view.
 *
 * `location` is the schema-level address of the issue: the stringified
 * stack trail (e.g. `components.schemas.User.properties.email`).
 */

import type { OasIssueType } from '@/context/generateTypes.ts'
import type { SerializedError } from '@/types/SerializedError.ts'

export type ParseIssue =
  | {
      protocol: 'oas'
      level: 'error'
      type: OasIssueType
      location: string
      message: string
      cause?: SerializedError
      /**
       * The error is at or below one operation or webhook that no generator
       * in the stack takes, so it does not fail the run.
       */
      leftOut?: true
    }
  | {
      protocol: 'oas'
      level: 'warning'
      type: OasIssueType
      location: string
      message: string
    }
  | {
      protocol: 'oas'
      level: 'debug'
      type: OasIssueType
      location: string
      message: string
    }
