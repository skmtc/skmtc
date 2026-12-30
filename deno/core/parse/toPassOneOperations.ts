/**
 * The operations of a path, as pass 1 keeps them. Internal: `mod.ts` does
 * not list this file.
 */
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import { isPlannedParse } from '@/oas/document/documentSource.ts'
import { nothing } from '@/dsl/Nothing.ts'
import { emptyArray } from '@/helpers/empty.ts'

/**
 * The operations of one path, as `toPathOperationsV3` parsed them. In a run
 * that gives files early, each lets go of its path item, parameters, request
 * body and responses as soon as it is parsed. Pass 1 then reads only where an
 * operation is and its security; the refs it holds and its issues are
 * already in the parse context. The file plan and the steps read operations
 * built again (`BuiltOnRead.start`), so no projection static or generator
 * reads one of these.
 */
export const toPassOneOperations = (operations: OasOperation[], context: ParseContextType): OasOperation[] => {
  if (isPlannedParse(context)) {
    operations.forEach(operation => {
      operation.pathItem = nothing
      operation.parameters = emptyArray
      operation.requestBody = nothing
      operation.responses = {}
    })
  }

  return operations
}
