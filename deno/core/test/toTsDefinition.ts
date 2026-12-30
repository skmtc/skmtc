import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import { nothing } from '@/dsl/Nothing.ts'
import { TsDefinition, type TsIdentifier } from '@skmtc/lang-typescript'

type ToTsDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: TsIdentifier
  value: Value
}

/** A `TsDefinition` with no comment above it, for a test that reads only its name, value or key. */
export const toTsDefinition = <Value extends GeneratedValue>({
  context,
  identifier,
  value
}: ToTsDefinitionArgs<Value>): TsDefinition<Value> =>
  new TsDefinition({ context, identifier, value, description: nothing, leadingComment: nothing })
