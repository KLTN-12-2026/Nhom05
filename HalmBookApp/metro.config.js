const { getDefaultConfig } = require('expo/metro-config');
const { createLanApi } = require('./scripts/lan-api.cjs');

const config = getDefaultConfig(__dirname);

// Use Metro's existing socket. No separate process or persistent port forwarding.
if (!process.env.EXPO_PUBLIC_API_URL?.trim() && !process.argv.includes('--tunnel')) {
  config.server.unstable_priorityMiddleware = [
    createLanApi(),
    ...(config.server.unstable_priorityMiddleware ?? []),
  ];
}

module.exports = config;
