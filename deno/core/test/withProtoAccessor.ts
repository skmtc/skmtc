/**
 * Runs `run` with the `__proto__` accessor on `Object.prototype`, as Node.js
 * and workerd have it. Deno removes the accessor, so a test of a key named
 * `__proto__` installs it to see what those runtimes do.
 *
 * Gives the result of `run` and the names `Object.prototype` gained while it
 * ran. Those names are deleted afterwards, and the accessor is put back as it
 * was, also when `run` throws.
 */
export const withProtoAccessor = <T>(run: () => T): { result: T; added: string[] } => {
  const before = Object.getOwnPropertyDescriptor(Object.prototype, '__proto__')
  const namesBefore = new Set(Object.getOwnPropertyNames(Object.prototype))

  Object.defineProperty(Object.prototype, '__proto__', {
    configurable: true,
    get() {
      return Object.getPrototypeOf(this)
    },
    set(prototype) {
      Object.setPrototypeOf(this, prototype)
    }
  })

  const toAdded = () =>
    Object.getOwnPropertyNames(Object.prototype).filter(
      name => name !== '__proto__' && !namesBefore.has(name)
    )

  try {
    const result = run()

    return { result, added: toAdded() }
  } finally {
    toAdded().forEach(name => Reflect.deleteProperty(Object.prototype, name))

    if (before) {
      Object.defineProperty(Object.prototype, '__proto__', before)
    } else {
      Reflect.deleteProperty(Object.prototype, '__proto__')
    }
  }
}
