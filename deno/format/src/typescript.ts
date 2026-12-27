import type { OxfmtConfig } from '@skmtc/core/FormatterConfig'
import type { LanguageFormatter } from '@/src/types.ts'
import { assertShallow } from '@/src/nesting.ts'
import { compileFile } from '@/src/wasm.ts'

export type TypescriptOptions = Omit<OxfmtConfig, 'formatter'>

export type TypescriptArgs = TypescriptOptions & {
  /** The compiled `@wasm-fmt/oxc_fmt/wasm`, for a bundle or a Cloudflare Worker. */
  wasm?: WebAssembly.Module
}

/** Formats TypeScript and JavaScript with oxfmt. */
export const typescript = ({ wasm, ...defaults }: TypescriptArgs = {}): LanguageFormatter => ({
  name: 'oxfmt',
  extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  load: async () => {
    const { format, initSync } = await import('@wasm-fmt/oxc_fmt/web')
    // The version is the one in deno.json: an import map does not apply here
    // when the package comes from JSR.
    const module = wasm ??
      await compileFile(() => import.meta.resolve('npm:@wasm-fmt/oxc_fmt@0.2.10/wasm'))
    initSync(module)

    return ({ path, content, config }) => {
      assertShallow(content)
      const options = config?.formatter === 'oxfmt' ? { ...defaults, ...config } : defaults
      return format(content, path, toPackageConfig(options))
    }
  }
})

/**
 * The options as the package reads them. Its type declarations have the names of
 * oxfmt, but it takes other values for four of them, so those go by the name of
 * the Rust field.
 */
const toPackageConfig = ({
  printWidth = 100,
  tabWidth,
  useTabs,
  endOfLine,
  semi = true,
  singleQuote,
  jsxSingleQuote,
  quoteProps,
  trailingComma,
  arrowParens,
  bracketSpacing,
  bracketSameLine,
  objectWrap,
  singleAttributePerLine
}: TypescriptOptions) => ({
  lineWidth: printWidth,
  indentWidth: tabWidth,
  indentStyle: useTabs ? 'tab' as const : 'space' as const,
  lineEnding: endOfLine,
  semicolons: semi ? 'always' : 'as-needed',
  singleQuote,
  jsxSingleQuote,
  quoteProps,
  trailingComma,
  arrow_parentheses: arrowParens === 'avoid' ? 'as-needed' : 'always',
  bracketSpacing,
  bracketSameLine,
  expand: objectWrap === 'collapse' ? 'never' : 'auto',
  attribute_position: singleAttributePerLine ? 'multiline' : 'auto'
})
