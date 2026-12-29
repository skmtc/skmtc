import type { ProjectionInsert } from '@/dsl/toProjectionInsert.ts'

/** What a projection inserts with: `insert`, for the file of the projection. */
export interface ProjectionInserts {
  /** Inserts a projection of any kind, or a schema, for the file of this projection. */
  insert: ProjectionInsert
}
