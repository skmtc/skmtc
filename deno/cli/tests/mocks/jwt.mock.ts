const toBase64Url = (value: unknown): string =>
  btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

/** An unsigned JWT with these claims: the CLI reads the scope, the hub checks the signature. */
export const jwtWith = (claims: Record<string, unknown>): string =>
  [toBase64Url({ alg: 'none' }), toBase64Url(claims), 'signature'].join('.')

/** The token of `skmtc login --operator`: `admin:control` alone. */
export const operatorJwt = (): string => jwtWith({ scope: 'admin:control' })

/** The token of a plain `skmtc login`. */
export const everydayJwt = (): string =>
  jwtWith({ scope: 'write:catalog write:releases admin:org offline_access' })
