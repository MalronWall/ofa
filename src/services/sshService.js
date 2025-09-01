const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { SSH_DIR, SSH_KEY_BASENAME } = require('../config');

function initSSH() {
  const privateKey = path.join(SSH_DIR, SSH_KEY_BASENAME);
  const publicKey  = `${privateKey}.pub`;
  const knownHosts = path.join(SSH_DIR, 'known_hosts');

  if (!fs.existsSync(SSH_DIR)) {
    fs.mkdirSync(SSH_DIR, { recursive: true });
    fs.chmodSync(SSH_DIR, 0o700);
  }

  if (!fs.existsSync(privateKey)) {
    console.log('[ssh] Generating ed25519 key…');
    spawnSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-f', privateKey], { stdio: 'inherit' });

    fs.chmodSync(privateKey, 0o600);
    if (fs.existsSync(publicKey)) fs.chmodSync(publicKey, 0o644);
  } else {
    console.log('[ssh] Key already exists.');
  }

  if (!fs.existsSync(knownHosts)) {
    fs.writeFileSync(knownHosts, '', { mode: 0o644 });
  }

  process.env.GIT_SSH_COMMAND = `ssh -i ${privateKey} -o StrictHostKeyChecking=no`;
  console.log('[ssh] GIT_SSH_COMMAND set.');
}

module.exports = { initSSH };
