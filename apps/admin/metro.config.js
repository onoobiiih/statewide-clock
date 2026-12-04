// Expo SDK 52+ detects npm workspaces automatically (packages/shared is watched).
const { getDefaultConfig } = require('expo/metro-config');
module.exports = getDefaultConfig(__dirname);
