const path = require('path');
const fs = require('fs');
const simpleGit = require('simple-git');
const { spawnSync } = require('child_process');
const { PROJECTS_DIR } = require('../config');

function inferProjectNameFromUrl(url) {
  let clean = url.replace(/\/+$/, '');
  const parts = clean.split(/[:/]/);
  let name = parts[parts.length - 1].replace(/\.git$/, '');
  return name || 'proj_' + Date.now();
}

function parseGitHost(url) {
  if (url.startsWith('http://') || url.startsWith('https://')) return null;
  let cleaned = url.replace(/^ssh:\/\//, '');
  const atIndex = cleaned.indexOf('@');
  if (atIndex >= 0) cleaned = cleaned.slice(atIndex + 1);
  const parts = cleaned.split(/[:/]/);
  return parts[0];
}

function sshKeyScan(domain, knownHostsPath) {
  if (!domain) return;
  console.log(`[git] ssh-keyscan ${domain}…`);
  const out = spawnSync('ssh-keyscan', [domain], { encoding: 'utf8' });
  if (out.stdout) {
    fs.appendFileSync(knownHostsPath, out.stdout);
    console.log(`[git] Host key added for ${domain}`);
  } else if (out.stderr) {
    console.log('[git] ssh-keyscan stderr:', out.stderr);
  }
}

async function cloneRepo(repoUrl, projectName) {
  const git = simpleGit(PROJECTS_DIR);
  await git.clone(repoUrl, projectName);
  return path.join(PROJECTS_DIR, projectName);
}

module.exports = {
  inferProjectNameFromUrl,
  parseGitHost,
  sshKeyScan,
  cloneRepo,
};
