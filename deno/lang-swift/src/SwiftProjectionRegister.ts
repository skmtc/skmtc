import type { SwiftRegisterArgs } from '@/src/register.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** The methods of a Swift projection that add imports and definitions to a file. */
export interface SwiftProjectionRegister {
  /**
   * Register imports and definitions in this projection's **own** export file
   * (`this.settings.exportPath`). For a different file use
   * {@link registerInto}.
   */
  register(args: SwiftRegisterArgs): void
  /**
   * Register imports and definitions in the file you name. {@link register}
   * always uses this projection's own export file.
   */
  registerInto(destinationPath: WorkspacePath, args: SwiftRegisterArgs): void
}
