const fs = require('fs');
const { AUTOSTART_FILE } = require('../config');

let cache = {};

function load() {
  try {
    cache = JSON.parse(fs.readFileSync(AUTOSTART_FILE, 'utf8') || '{}');
  } catch (e) {
    console.error('[autostartStore.load] JSON error:', e.message);
    cache = {};
  }
  return cache;
}

function save() {
  try {
    fs.writeFileSync(AUTOSTART_FILE, JSON.stringify(cache, null, 2));
  } catch (e) {
    console.error('[autostartStore.save] Error:', e.message);
  }
}

function getAll() {
  return cache;
}

function set(projectName, entry) {
  cache[projectName] = entry;
  save();
}

function remove(projectName) {
  delete cache[projectName];
  save();
}

load();

module.exports = { load, save, getAll, set, remove };
