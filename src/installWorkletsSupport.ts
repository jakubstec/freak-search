import type { HybridObject } from 'react-native-nitro-modules'
import { NitroModules } from 'react-native-nitro-modules'

let installed = false

/**
 * Registers Nitro HybridObject boxing for react-native-worklets.
 * Nitro 0.36 may install this itself; keep a guarded fallback.
 */
export function installWorkletsSupport(): void {
  if (installed) {
    return
  }
  installed = true

  try {
    const { registerCustomSerializable } =
      require('react-native-worklets') as typeof import('react-native-worklets')

    const boxedNitroProxy = NitroModules.box(NitroModules)
    registerCustomSerializable({
      name: 'nitro.HybridObject',
      determine(value): value is HybridObject<{}> {
        'worklet'
        const nitroProxy = boxedNitroProxy.unbox()
        return nitroProxy.isHybridObject(value)
      },
      pack(value) {
        'worklet'
        const nitroProxy = boxedNitroProxy.unbox()
        return nitroProxy.box(value)
      },
      unpack(value) {
        'worklet'
        return value.unbox()
      },
    })
  } catch {
    // react-native-worklets is an optional peer at runtime.
  }
}
