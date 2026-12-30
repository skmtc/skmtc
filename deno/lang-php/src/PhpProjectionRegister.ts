import type { PhpRegisterArgs } from '@/src/register.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** The methods of a PHP projection that add imports and definitions to a file. */
export interface PhpProjectionRegister {
  /**
   * Register imports and definitions in this projection's **own** export file
   * (`this.settings.exportPath`). For a different file use
   * {@link registerInto}.
   */
  register(args: PhpRegisterArgs): void
  /**
   * Register imports and definitions in the file you name. {@link register}
   * always uses this projection's own export file.
   */
  registerInto(destinationPath: WorkspacePath, args: PhpRegisterArgs): void
}
