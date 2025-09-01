const fs = require('fs');
const path = require('path');
const { exec, spawnSync, spawn } = require('child_process');
const { PROJECTS_DIR, PORT_RANGE_START, PORT_RANGE_END } = require('../config');

const runningProjects = {}; // { [projectName]: { port, pid, startTime } }

function detectPackageManager(dir) {
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bunfig.toml'))) return 'bun';
  return 'npm';
}

function validatePortInRange(port) {
  if (PORT_RANGE_START == null || PORT_RANGE_END == null) return true;
  return port >= PORT_RANGE_START && port <= PORT_RANGE_END;
}

function startProject(projectName, port) {
  if (runningProjects[projectName]) {
    console.log(`[startProject] ${projectName} already running`);
    return;
  }
  if (!validatePortInRange(port)) {
    throw new Error(`Port ${port} is outside allowed range ${PORT_RANGE_START}-${PORT_RANGE_END}`);
  }

  const projectPath = path.join(PROJECTS_DIR, projectName);
  const packageJsonPath = path.join(projectPath, 'package.json');
  let child;

  if (fs.existsSync(packageJsonPath)) {
    const pkgManager = detectPackageManager(projectPath);
    console.log(`[startProject] ${projectName}: ${pkgManager} project`);

    console.log(`[startProject] Installing dependencies with ${pkgManager}…`);
    spawnSync(pkgManager, ['install'], { cwd: projectPath, stdio: 'inherit' });

    const startArgs =
      pkgManager === 'yarn' ? ['start'] :
        pkgManager === 'bun'  ? ['run', 'start'] :
          ['run', 'start']; // npm & pnpm

    console.log(`[startProject] Launch "${pkgManager} ${startArgs.join(' ')}" on ${port}`);
    child = spawn(pkgManager, startArgs, {
      cwd: projectPath,
      env: { ...process.env, PORT: String(port) },
      stdio: 'inherit',
    });
  } else {
    const command = `npx http-server "${projectPath}" -p ${port}`;
    console.log(`[startProject] Static http-server on ${port}`);
    child = exec(command, (error, stdout, stderr) => {
      if (error) console.error(`[${projectName}] Error: ${error.message}`);
      if (stderr) console.error(`[${projectName}] stderr: ${stderr}`);
      if (stdout) console.log(`[${projectName}] stdout: ${stdout}`);
    });
  }

  runningProjects[projectName] = { port, pid: child.pid, startTime: new Date() };
  child.on('exit', (code, signal) => {
    console.log(`[startProject] ${projectName} stopped (code ${code}, sig ${signal})`);
    delete runningProjects[projectName];
  });
}

function stopProject(projectName) {
  const info = runningProjects[projectName];
  if (!info) return false;
  try {
    process.kill(info.pid);
    console.log(`[stopProject] PID ${info.pid} (${projectName}) stopped.`);
  } catch (e) {
    console.error(`[stopProject] Error:`, e.message);
  }
  delete runningProjects[projectName];
  return true;
}

function listProjects() {
  return fs
    .readdirSync(PROJECTS_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort((a, b) => a.localeCompare(b));
}

function getRunning() {
  return runningProjects;
}

function autoStartAll(autoStartMap) {
  for (const [name, info] of Object.entries(autoStartMap || {})) {
    if (!info?.auto || !info?.port) continue;
    try {
      console.log(`[autoStart] ${name} -> ${info.port}`);
      startProject(name, info.port);
    } catch (e) {
      console.error(`[autoStart] ${name} failed:`, e.message);
    }
  }
}

module.exports = {
  startProject,
  stopProject,
  listProjects,
  getRunning,
  autoStartAll,
  validatePortInRange,
};
