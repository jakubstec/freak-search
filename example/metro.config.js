const path = require('path')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const { getBundleModeMetroConfig } = require('react-native-worklets/bundleMode')

const root = path.resolve(__dirname, '..')
const pak = require('../package.json')
const modules = Object.keys({ ...pak.peerDependencies, ...pak.devDependencies })

const config = {
  watchFolders: [root],
  resolver: {
    extraNodeModules: modules.reduce((acc, name) => {
      acc[name] = path.join(__dirname, 'node_modules', name)
      return acc
    }, {}),
  },
}

module.exports = getBundleModeMetroConfig(
  mergeConfig(getDefaultConfig(__dirname), config)
)
