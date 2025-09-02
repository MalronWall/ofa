const express = require('express');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');

const { PROJECTS_DIR, PORT_RANGE_START, PORT_RANGE_END, SSH_DIR, SSH_KEY_BASENAME } = require('../config');
const { getAll, set, remove: removeAuto, load } = require('../services/autostartStore');
const { listProjects, getRunning, startProject, stopProject, validatePortInRange } = require('../services/projectService');
const { inferProjectNameFromUrl, parseGitHost, sshKeyScan, cloneRepo } = require('../services/gitService');

const router = express.Router();

router.get('/', (req, res) => {
  const projects = listProjects();
  const runningProjects = getRunning();
  const autoStartProjects = getAll();

  const fwdHost = req.headers['x-forwarded-host'];
  const rawHost = (fwdHost ? fwdHost.split(',')[0] : (req.get('host') || req.hostname));
  const clientHost = (rawHost || '').split(':')[0];

  res.render('index', {
    projects,
    runningProjects,
    autoStartProjects,
    portRangeStart: PORT_RANGE_START,
    portRangeEnd: PORT_RANGE_END,
    clientHost,
  });
});

// Toggle autostart
router.post('/toggleAutostart', (req, res) => {
  const { projectName, autoStart } = req.body;
  if (!projectName) return res.status(400).send('projectName missing.');

  const existing = getAll()[projectName] || { auto: false, port: null };
  existing.auto = (autoStart === 'true');
  set(projectName, existing);
  return res.redirect('/');
});

// Delete project
router.post('/delete', (req, res) => {
  const { projectName } = req.body;
  if (!projectName) return res.status(400).send('projectName missing.');

  const projectPath = path.join(PROJECTS_DIR, projectName);
  if (!fs.existsSync(projectPath)) return res.status(404).send('This project does not exist.');

  fs.rmSync(projectPath, { recursive: true, force: true });
  stopProject(projectName);
  removeAuto(projectName);
  return res.redirect('/');
});

// Clone project
router.post('/clone', async (req, res) => {
  try {
    let { repoUrl, projectName } = req.body;
    if (!repoUrl) return res.status(400).send('Repo URL missing.');
    if (!projectName) projectName = inferProjectNameFromUrl(repoUrl);

    const domain = parseGitHost(repoUrl);
    if (domain) {
      const knownHosts = path.join(SSH_DIR, 'known_hosts');
      sshKeyScan(domain, knownHosts);
    }

    await cloneRepo(repoUrl, projectName);
    return res.redirect('/');
  } catch (e) {
    console.error(e);
    return res.status(500).send('Error while cloning the project: ' + e.message);
  }
});

// Start project
router.post('/start', (req, res) => {
  const { projectName, port } = req.body;
  if (!projectName || !port) return res.status(400).send('projectName or port missing.');

  const intPort = parseInt(port, 10);
  if (!validatePortInRange(intPort)) {
    return res.status(400).send(`Port outside allowed range ${PORT_RANGE_START}-${PORT_RANGE_END}.`);
  }

  const autoMap = getAll();
  const existing = autoMap[projectName] || { auto: false, port: null };
  existing.port = intPort;
  set(projectName, existing);

  try {
    startProject(projectName, intPort);
  } catch (e) {
    return res.status(400).send(e.message);
  }
  return res.redirect('/');
});

// Stop project
router.post('/stop', (req, res) => {
  const { projectName } = req.body;
  if (!projectName) return res.status(400).send('projectName missing.');
  const ok = stopProject(projectName);
  if (!ok) return res.status(404).send('Project not found or not started.');
  return res.redirect('/');
});

// Retrieve public key
router.get('/publicKey', (req, res) => {
  const pubKeyPath = path.join(SSH_DIR, `${SSH_KEY_BASENAME}.pub`);
  if (!fs.existsSync(pubKeyPath)) return res.status(404).send('No public key generated');
  const content = fs.readFileSync(pubKeyPath, 'utf8');
  res.setHeader('Content-Type', 'text/plain');
  return res.send(content);
});

// Test SSH
router.get('/testSSH', (req, res) => {
  const cmd = `ssh -i ${path.join(SSH_DIR, SSH_KEY_BASENAME)} -o StrictHostKeyChecking=no -T git@github.com`;
  exec(cmd, (error, stdout, stderr) => {
    const combined = (stdout || '') + (stderr || '');
    if (combined.includes('successfully authenticated')) {
      return res.send(`SSH test OK:\n${combined}`);
    }
    return res.send(`SSH test failed:\n${combined}`);
  });
});

module.exports = router;
