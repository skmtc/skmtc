/**
 * The start of the name of the temporary `deno.json` that `install` and
 * `clone` read a planned stack with. The file is in the project folder,
 * because a workspace folder must be below its config. `dev` does not watch
 * it and `deploy` does not upload it. The copy that a failed command puts
 * beside a path to restore has the same start, so `dev` does not watch that.
 */
export const STACK_CONFIG_PREFIX = '.skmtc-stack-'

export const toStackConfigName = (): string => `${STACK_CONFIG_PREFIX}${crypto.randomUUID()}.json`
