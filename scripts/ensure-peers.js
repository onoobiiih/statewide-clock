// Some hosts install with --legacy-peer-deps, which skips the peer packages Expo needs
// (expo-asset, query-string, ...). This re-runs a normal install once in that case.
const { execSync } = require('node:child_process');
const legacy = String(process.env.npm_config_legacy_peer_deps) === 'true';
if (legacy && !process.env.SW_PEERS_FIXED) {
  console.log('[statewide] reinstalling with peer dependencies…');
  execSync('npm install --legacy-peer-deps=false --no-audit --no-fund', {
    stdio: 'inherit',
    env: { ...process.env, SW_PEERS_FIXED: '1', npm_config_legacy_peer_deps: 'false' },
  });
}
