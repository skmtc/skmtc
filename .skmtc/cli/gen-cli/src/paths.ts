/**
 * The folder the whole command tree is written to. A clone that writes
 * elsewhere changes this one constant.
 */
export const CLI_ROOT = '@/cli'

/**
 * The base files the generated code imports (spec §6.2). They are not
 * generated: the project holds them, copied from `cf` and adapted. The
 * request itself is the SDK's: `@skmtc/gen-sdk` names its files.
 */
export const LIB_PARSE = `${CLI_ROOT}/lib/parse.ts`
export const LIB_SCHEMA = `${CLI_ROOT}/lib/schema.ts`
export const LIB_RUN = `${CLI_ROOT}/lib/run.ts`
export const LIB_EXIT = `${CLI_ROOT}/lib/exit.ts`
export const LIB_REQUEST = `${CLI_ROOT}/lib/request.ts`
export const LIB_LAZY = `${CLI_ROOT}/lib/lazy.ts`
export const LIB_VALUES = `${CLI_ROOT}/lib/values.ts`
export const LIB_BODY = `${CLI_ROOT}/lib/body.ts`
export const LIB_OUTPUT = `${CLI_ROOT}/lib/output.ts`
export const LIB_PROGRESS = `${CLI_ROOT}/lib/progress.ts`
export const LIB_PROMPT = `${CLI_ROOT}/lib/prompt.ts`
