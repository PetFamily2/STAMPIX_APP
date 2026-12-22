const { createHash } = require('node:crypto');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const {
  createWebIconResolver,
} = require('./scripts/lib/web-icon-resolver.cjs');

const config = getDefaultConfig(__dirname);
// Expo replaces EXPO_PUBLIC_* at transform time. Keep cached transforms
// separate even when the same checkout exports several rollout profiles.
const publicInputs = Object.keys(process.env)
  .filter((key) => key.startsWith('EXPO_PUBLIC_'))
  .sort()
  .map((key) => [key, process.env[key]]);
config.cacheVersion = [
  config.cacheVersion,
  createHash('sha256').update(JSON.stringify(publicInputs)).digest('hex'),
].join('-');
config.resolver.resolveRequest = createWebIconResolver(
  config.resolver.resolveRequest,
  require.resolve('./lib/web-icons/lucide.web.js'),
  require.resolve('./lib/web-icons/expo.web.js')
);

module.exports = withNativeWind(config, { input: './global.css' });
