try { require('dotenv').config() } catch (_) {}

const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const path = require("path");
const simpleGit = require("simple-git");
const { exec, spawnSync, spawn } = require("child_process");
const fs = require("fs");

const app = express();

const PORT = process.env.APP_PORT || 3000;
const PROJECTS_DIR = process.env.PROJECTS_DIR || path.join(__dirname, "projects");
const AUTOSTART_FILE = path.join(__dirname, "autostart.json");

const PORT_RANGE_START = process.env.PROJECTS_PORT_RANGE_START
  ? parseInt(process.env.PROJECTS_PORT_RANGE_START, 10)
  : null
const PORT_RANGE_END = process.env.PROJECTS_PORT_RANGE_END
  ? parseInt(process.env.PROJECTS_PORT_RANGE_END, 10)
  : null


// ----------------------------------------------------------------------
// 1) Load / Save autostart + port
// ----------------------------------------------------------------------
let autoStartProjects = {};
function loadAutoStart() {
  if (fs.existsSync(AUTOSTART_FILE)) {
    try {
      const data = fs.readFileSync(AUTOSTART_FILE, "utf8");
      autoStartProjects = JSON.parse(data);
    } catch (err) {
      console.error("[loadAutoStart] JSON Error:", err.message);
      autoStartProjects = {};
    }
  } else {
    autoStartProjects = {};
  }
}

function saveAutoStart() {
  try {
    fs.writeFileSync(AUTOSTART_FILE, JSON.stringify(autoStartProjects, null, 2));
  } catch (err) {
    console.error("[saveAutoStart] Error:", err.message);
  }
}

// Load autostart config
loadAutoStart();

// ----------------------------------------------------------------------
// 2) init SSH + environment
// ----------------------------------------------------------------------
function initSSH() {
  const sshDir = "/root/.ssh";
  const privateKey = path.join(sshDir, "id_ed25519_ofa");
  const publicKey = `${privateKey}.pub`;
  const knownHosts = path.join(sshDir, "known_hosts");

  // Ensure .ssh folder
  if (!fs.existsSync(sshDir)) {
    fs.mkdirSync(sshDir, { recursive: true });
    fs.chmodSync(sshDir, 0o700);
  }

  // Generate key if needed
  if (!fs.existsSync(privateKey)) {
    console.log("[initSSH] Generating an ed25519 SSH key...");
    spawnSync("ssh-keygen", ["-t", "ed25519", "-N", "", "-f", privateKey]);

    fs.chmodSync(privateKey, 0o600);
    fs.chmodSync(publicKey, 0o644);
    fs.chmodSync(sshDir, 0o700);
    spawnSync("chmod", ["700", sshDir]);
    spawnSync("chmod", ["600", privateKey]);
    spawnSync("chmod", ["644", publicKey]);

    console.log("[initSSH] Created new SSH key at", privateKey);
  } else {
    console.log("[initSSH] SSH key already exists, no regeneration needed.");
  }

  // Create known_hosts file if missing
  if (!fs.existsSync(knownHosts)) {
    fs.writeFileSync(knownHosts, "", { mode: 0o644 });
  }

  // Set GIT_SSH_COMMAND so that simple-git uses our private key
  process.env.GIT_SSH_COMMAND = `ssh -i ${privateKey} -o StrictHostKeyChecking=no`;
  console.log("[initSSH] GIT_SSH_COMMAND set. Git will use this key.");
}

initSSH();

// ----------------------------------------------------------------------
// 3) Express config
// ----------------------------------------------------------------------
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(cors());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());

// Serve static files from /public if needed
app.use(express.static(path.join(__dirname, "public")));

// In-memory info about running projects: { projectName: {port, pid, startTime} }
let runningProjects = {};

// ----------------------------------------------------------------------
// 4) Autostart
// ----------------------------------------------------------------------
function autoStartAllProjects() {
  const entries = Object.entries(autoStartProjects);
  for (const [projName, info] of entries) {
    if (!info.auto || !info.port) continue;
    const portToUse = info.port;
    console.log(`[autoStartAllProjects] Relaunching ${projName} on port ${portToUse}`);
    startProject(projName, portToUse);
  }
}

// Start a local http-server on a given port (static OR Node project with package.json)
function startProject(projectName, port) {
  if (runningProjects[projectName]) {
    console.log(`[startProject] ${projectName} is already running!`)
    return
  }

  const projectPath = path.join(PROJECTS_DIR, projectName)
  const packageJsonPath = path.join(projectPath, "package.json")
  let child // will hold the spawned process

  /**
   * Helper: pick package manager by lock‑file heuristic
   */
  function detectPackageManager(dir) {
    if (fs.existsSync(path.join(dir, "yarn.lock"))) return "yarn"
    if (fs.existsSync(path.join(dir, "pnpm-lock.yaml"))) return "pnpm"
    if (fs.existsSync(path.join(dir, "bun.lockb")) || fs.existsSync(path.join(dir, "bunfig.toml"))) return "bun"
    return "npm"
  }

  if (fs.existsSync(packageJsonPath)) {
    // ---------- Node / JS project ----------
    const pkgManager = detectPackageManager(projectPath)
    console.log(`[startProject] Detected ${pkgManager} project in ${projectName}`)

    // 1) install deps (blocking)
    try {
      console.log(`[startProject] Installing dependencies with ${pkgManager}...`)
      spawnSync(pkgManager, ["install"], { cwd: projectPath, stdio: "inherit" })
    } catch (err) {
      console.error(`[startProject] ${pkgManager} install failed:`, err.message)
      return
    }

    // 2) start script
    const startArgs = pkgManager === "yarn"
      ? ["start"]
      : pkgManager === "bun"
        ? ["run", "start"]
        : ["run", "start"] // npm & pnpm

    console.log(`[startProject] Launching "${pkgManager} ${startArgs.join(" ")}" on port ${port}`)

    child = spawn(pkgManager, startArgs, {
      cwd: projectPath,
      env: { ...process.env, PORT: String(port) }, // force the PORT env
      stdio: "inherit"
    })
  } else {
    // ---------- Pure static folder ----------
    const command = `npx http-server "${projectPath}" -p ${port}`
    console.log(`[startProject] Launching static http-server on port ${port}`)
    child = exec(command, (error, stdout, stderr) => {
      if (error) console.error(`[${projectName}] Error: ${error.message}`)
      if (stderr) console.error(`[${projectName}] stderr: ${stderr}`)
      if (stdout) console.log(`[${projectName}] stdout: ${stdout}`)
    })
  }

  // Register the running process
  runningProjects[projectName] = {
    port,
    pid: child.pid,
    startTime: new Date()
  }

  // Auto‑cleanup on exit
  child.on("exit", (code, signal) => {
    console.log(`[startProject] ${projectName} stopped (code ${code}, signal ${signal})`)
    delete runningProjects[projectName]
  })
}

// Relaunch at startup
autoStartAllProjects();

// ----------------------------------------------------------------------
// 5) Utility: parse domain from an SSH-type or other Git URL
// e.g. "git@somegitlab.com:myorg/repo.git" -> "somegitlab.com"
//      "ssh://mycustomgit.com/repos/test.git" -> "mycustomgit.com"
//      "https://github.com/myorg/repo.git" -> "github.com" (but we skip scanning for https)
// ----------------------------------------------------------------------
function parseGitHost(url) {
  // If it's https? no need to known_hosts
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return null; // we skip
  }

  // Could be "git@host:org/repo.git" or "ssh://host/..."
  // Let's remove 'ssh://' if present
  let cleaned = url.replace(/^ssh:\/\//, "");
  // If it looks like "git@domain:org/repo"
  // then split by '@' -> domain + path
  // or if it starts with domain directly -> parse by '/'
  // We'll do a simplistic approach:
  const atIndex = cleaned.indexOf("@");
  if (atIndex >= 0) {
    cleaned = cleaned.slice(atIndex + 1); // remove "git@" part
  }
  // now we might have "somegitlab.com:org/repo.git" or "somegitlab.com/org/repo.git"
  // split by ':' or '/'
  const parts = cleaned.split(/[:/]/);
  // the first part should be the host
  return parts[0];
}

// A small helper to run ssh-keyscan for a domain
function sshKeyScan(domain) {
  if (!domain) return;
  const sshDir = "/root/.ssh";
  const knownHosts = path.join(sshDir, "known_hosts");

  console.log(`[clone] Running ssh-keyscan for ${domain}...`);
  const keyscan = spawnSync("ssh-keyscan", [domain], { encoding: "utf8" });
  if (keyscan.stdout) {
    fs.appendFileSync(knownHosts, keyscan.stdout);
    console.log(`[clone] Added host key for ${domain}`);
  } else if (keyscan.stderr) {
    console.log("[clone] ssh-keyscan stderr:", keyscan.stderr);
  }
}

// ----------------------------------------------------------------------
// 6) Routes
// ----------------------------------------------------------------------
app.get("/", (req, res) => {
  const projects = fs
    .readdirSync(PROJECTS_DIR, { withFileTypes: true })
    .filter((dir) => dir.isDirectory())
    .map((dir) => dir.name)
    .sort((aDirName, bDirName) => aDirName.localeCompare(bDirName))

  res.render("index", {
    projects,
    runningProjects,
    autoStartProjects,
    portRangeStart: PORT_RANGE_START,
    portRangeEnd: PORT_RANGE_END
  })
})

// Toggle autostart
app.post("/toggleAutostart", (req, res) => {
  const { projectName, autoStart } = req.body;
  if (!projectName) {
    return res.status(400).send("projectName missing.");
  }
  const existing = autoStartProjects[projectName] || { auto: false, port: null };
  existing.auto = (autoStart === "true");
  autoStartProjects[projectName] = existing;
  saveAutoStart();
  return res.redirect("/");
});

// Delete a project
app.post("/delete", (req, res) => {
  const { projectName } = req.body;
  if (!projectName) {
    return res.status(400).send("projectName missing.");
  }
  const projectPath = path.join(PROJECTS_DIR, projectName);
  if (!fs.existsSync(projectPath)) {
    return res.status(404).send("This project does not exist.");
  }
  fs.rmSync(projectPath, { recursive: true, force: true });
  delete runningProjects[projectName];
  delete autoStartProjects[projectName];
  saveAutoStart();
  return res.redirect("/");
});

// Clone a project
app.post("/clone", async (req, res) => {
  try {
    let { repoUrl, projectName } = req.body;
    if (!repoUrl) {
      return res.status(400).send("Repo URL missing.");
    }
    if (!projectName) {
      projectName = inferProjectNameFromUrl(repoUrl);
    }

    // If it's an SSH-based URL, parse the domain and do ssh-keyscan
    const domain = parseGitHost(repoUrl);
    if (domain) {
      sshKeyScan(domain);
    }

    const git = simpleGit(PROJECTS_DIR);
    await git.clone(repoUrl, projectName);

    return res.redirect("/");
  } catch (error) {
    console.error(error);
    return res
      .status(500)
      .send("Error while cloning the project: " + error.message);
  }
});

function inferProjectNameFromUrl(url) {
  let clean = url.replace(/\/+$/, "");
  const parts = clean.split(/[:/]/);
  let name = parts[parts.length - 1].replace(/\.git$/, "");
  return name || "proj_" + Date.now();
}

// Start a project
app.post("/start", (req, res) => {
  const { projectName, port } = req.body;
  if (!projectName || !port) {
    return res.status(400).send("projectName or port missing.");
  }
  if (runningProjects[projectName]) {
    return res
      .status(400)
      .send(
        `Project ${projectName} is already started on port ${runningProjects[projectName].port}`
      );
  }

  const existing = autoStartProjects[projectName] || { auto: false, port: null };
  const intPort = parseInt(port, 10);
  existing.port = intPort;
  autoStartProjects[projectName] = existing;
  saveAutoStart();

  startProject(projectName, intPort);

  return res.redirect("/");
});

// Stop a project
app.post("/stop", (req, res) => {
  const { projectName } = req.body;
  if (!projectName) {
    return res.status(400).send("projectName missing.");
  }
  const projectInfo = runningProjects[projectName];
  if (!projectInfo) {
    return res.status(404).send("Project not found or not started.");
  }
  try {
    process.kill(projectInfo.pid);
    console.log(`Process ${projectInfo.pid} (project ${projectName}) stopped.`);
  } catch (err) {
    console.error(`Error stopping project ${projectName}:`, err.message);
  }
  delete runningProjects[projectName];
  return res.redirect("/");
});

// Retrieve the public key
app.get("/publicKey", (req, res) => {
  const sshDir = "/root/.ssh";
  const pubKeyPath = path.join(sshDir, "id_ed25519_ofa.pub");
  if (!fs.existsSync(pubKeyPath)) {
    return res.status(404).send("No public key generated");
  }
  const content = fs.readFileSync(pubKeyPath, "utf8");
  res.setHeader("Content-Type", "text/plain");
  return res.send(content);
});

// Test SSH connection (by default with github.com, but you could param if needed)
app.get("/testSSH", (req, res) => {
  // You could adapt this route to test another domain, but here's an example
  const cmd =
    "ssh -i /root/.ssh/id_ed25519_ofa -o StrictHostKeyChecking=no -T git@github.com";
  exec(cmd, (error, stdout, stderr) => {
    const combined = stdout + stderr;
    if (combined.includes("successfully authenticated")) {
      return res.send(`SSH test OK:\n${combined}`);
    }
    return res.send(`SSH test failed:\n${combined}`);
  });
});

// Start the server
app.listen(PORT, () => {
  console.log(`OFA interface running on port ${PORT}`);
});
