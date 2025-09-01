try { require('dotenv').config(); } catch (_) {}

const path = require('path');
const fs = require('fs');

const ROOT_DIR = path.resolve(__dirname, '..');

const APP_PORT = parseInt(process.env.APP_PORT || '3000', 10);
const PROJECTS_DIR = process.env.PROJECTS_DIR || path.join(ROOT_DIR, 'projects');
const DATA_DIR = path.join(ROOT_DIR, 'data');

const PORT_RANGE_START = process.env.PROJECTS_PORT_RANGE_START
  ? parseInt(process.env.PROJECTS_PORT_RANGE_START, 10)
  : null;
const PORT_RANGE_END = process.env.PROJECTS_PORT_RANGE_END
  ? parseInt(process.env.PROJECTS_PORT_RANGE_END, 10)
  : null;

const SSH_DIR = process.env.SSH_DIR || '/root/.ssh';
const SSH_KEY_BASENAME = 'id_ed25519_ofa';

const VIEWS_DIR = path.join(ROOT_DIR, 'views');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const AUTOSTART_FILE = path.join(DATA_DIR, 'autostart.json');
// bootstrap file if missing
if (!fs.existsSync(AUTOSTART_FILE)) fs.writeFileSync(AUTOSTART_FILE, '{}');

module.exports = {
  ROOT_DIR,
  APP_PORT,
  PROJECTS_DIR,
  DATA_DIR,
  AUTOSTART_FILE,
  PORT_RANGE_START,
  PORT_RANGE_END,
  SSH_DIR,
  SSH_KEY_BASENAME,
  VIEWS_DIR,
  PUBLIC_DIR,
};
