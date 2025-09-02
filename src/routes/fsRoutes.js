const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const { PROJECTS_DIR } = require('../config');

/** Helpers **/
function projectRoot(projectName) {
  if (!projectName) throw new Error('Missing projectName');
  return path.join(PROJECTS_DIR, projectName);
}
function resolveSafe(projectName, relPath = '') {
  const root = projectRoot(projectName);
  const candidate = path.normalize(path.join(root, relPath));
  if (!candidate.startsWith(root)) throw new Error('Invalid path');
  return { root, abs: candidate };
}
function isHidden(name) {
  return name === '.git' || name === 'node_modules';
}

/** List directory */
router.get('/list', (req, res) => {
  try {
    const { projectName, dir = '' } = req.query;
    const { abs } = resolveSafe(projectName, dir);

    if (!fs.existsSync(abs)) return res.status(404).json({ error: 'Not found' });
    const stat = fs.statSync(abs);
    if (!stat.isDirectory()) return res.status(400).json({ error: 'Not a directory' });

    const entries = fs.readdirSync(abs, { withFileTypes: true })
      .filter(d => !isHidden(d.name))
      .map(d => ({ name: d.name, type: d.isDirectory() ? 'dir' : 'file' }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));

    // build breadcrumb from rel path
    const cleanRel = path.normalize(dir).replace(/^(\.|\/)+/, '').replace(/\\/g, '/');
    const parts = cleanRel ? cleanRel.split('/') : [];
    const breadcrumb = [{ label: projectName, rel: '' }];
    let accum = [];
    for (const p of parts) {
      accum.push(p);
      breadcrumb.push({ label: p, rel: accum.join('/') });
    }

    res.json({ path: cleanRel, entries, breadcrumb });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Read file (text) */
router.get('/file', (req, res) => {
  try {
    const { projectName, file } = req.query;
    const { abs } = resolveSafe(projectName, file);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: 'Not found' });
    const stat = fs.statSync(abs);
    if (!stat.isFile()) return res.status(400).json({ error: 'Not a file' });

    // simple size guard (5 MB)
    if (stat.size > 5 * 1024 * 1024) {
      return res.status(413).json({ error: 'File too large (max 5MB)' });
    }
    const content = fs.readFileSync(abs, 'utf8');
    res.json({ path: file, content });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Serve raw file (inline) for preview (images, pdf, etc.) */
router.get('/raw', (req, res) => {
  try {
    const { projectName, file } = req.query || {};
    if (!projectName || !file) return res.status(400).send('Missing params');

    const { abs } = resolveSafe(projectName, file);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      return res.status(404).send('Not found');
    }

    const ext = (abs.split('.').pop() || '').toLowerCase();
    const mime =
      ext === 'png'  ? 'image/png'       :
        ext === 'jpg'  || ext === 'jpeg' ? 'image/jpeg'     :
          ext === 'gif'  ? 'image/gif'       :
            ext === 'webp' ? 'image/webp'      :
              ext === 'svg'  ? 'image/svg+xml'   :
                ext === 'pdf'  ? 'application/pdf' :
                  'application/octet-stream';

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(abs)}"`);
    fs.createReadStream(abs).pipe(res);
  } catch (e) {
    res.status(400).send(e.message);
  }
});

/** Save file (text) */
router.post('/save', (req, res) => {
  try {
    const { projectName, file, content } = req.body || {};
    if (typeof content !== 'string') return res.status(400).json({ error: 'Invalid content' });
    const { abs } = resolveSafe(projectName, file);

    // Ensure parent dir exists and target is a file (or new file inside project)
    const dir = path.dirname(abs);
    if (!fs.existsSync(dir)) return res.status(400).json({ error: 'Invalid parent directory' });

    fs.writeFileSync(abs, content, 'utf8');
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Create empty file in a directory */
router.post('/newFile', (req, res) => {
  try {
    const { projectName, dir = '', name } = req.body || {};
    if (!projectName || !name) return res.status(400).json({ error: 'Missing params' });
    if (/[\\/]/.test(name)) return res.status(400).json({ error: 'Invalid filename' });

    const { abs } = resolveSafe(projectName, path.posix.join(dir, name));
    const parent = path.dirname(abs);
    if (!fs.existsSync(parent)) return res.status(400).json({ error: 'Invalid target directory' });
    if (fs.existsSync(abs)) return res.status(409).json({ error: 'File already exists' });

    fs.writeFileSync(abs, '', 'utf8');
    res.json({ ok: true, file: path.posix.join(dir, name) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Create directory in a directory */
router.post('/newFolder', (req, res) => {
  try {
    const { projectName, dir = '', name } = req.body || {};
    if (!projectName || !name) return res.status(400).json({ error: 'Missing params' });
    if (/[\\/]/.test(name)) return res.status(400).json({ error: 'Invalid folder name' });

    const targetRel = path.posix.join(dir, name);
    const { abs } = resolveSafe(projectName, targetRel);

    const parent = path.dirname(abs);
    if (!fs.existsSync(parent)) return res.status(400).json({ error: 'Invalid target directory' });
    if (fs.existsSync(abs))   return res.status(409).json({ error: 'Folder already exists' });

    fs.mkdirSync(abs);
    res.json({ ok: true, dir: targetRel });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Rename file (same directory) */
router.post('/rename', (req, res) => {
  try {
    const { projectName, from, to } = req.body || {};
    if (!projectName || !from || !to) return res.status(400).json({ error: 'Missing params' });
    if (/[\\/]/.test(path.posix.basename(to)) === false && /[\\/]/.test(to)) {
      // autorise un path relatif complet, mais on forcera même dossier ci-dessous
    }
    const { abs: fromAbs } = resolveSafe(projectName, from);
    const { abs: toAbs }   = resolveSafe(projectName, to);

    if (!fs.existsSync(fromAbs)) return res.status(404).json({ error: 'Source not found' });
    const fromDir = path.dirname(fromAbs);
    const toDir   = path.dirname(toAbs);
    if (fromDir !== toDir) return res.status(400).json({ error: 'Must stay in same directory' });
    if (fs.existsSync(toAbs)) return res.status(409).json({ error: 'Target already exists' });

    fs.renameSync(fromAbs, toAbs);
    res.json({ ok: true, file: to });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Duplicate file to *_bis.ext (or *_bis(2).ext …) */
router.post('/duplicate', (req, res) => {
  try {
    const { projectName, file } = req.body || {};
    if (!projectName || !file) return res.status(400).json({ error: 'Missing params' });

    const { abs: srcAbs } = resolveSafe(projectName, file);
    if (!fs.existsSync(srcAbs) || !fs.statSync(srcAbs).isFile()) {
      return res.status(404).json({ error: 'Source file not found' });
    }

    const p = path.posix.parse(file); // {dir, base, name, ext}
    const baseName = p.name;          // sans extension
    const ext = p.ext || '';
    let targetRel = path.posix.join(p.dir || '', `${baseName}_bis${ext}`);
    let { abs: targetAbs } = resolveSafe(projectName, targetRel);

    if (fs.existsSync(targetAbs)) {
      // trouve *_bis(2), *_bis(3)…
      let i = 2;
      while (true) {
        targetRel = path.posix.join(p.dir || '', `${baseName}_bis(${i})${ext}`);
        targetAbs = resolveSafe(projectName, targetRel).abs;
        if (!fs.existsSync(targetAbs)) break;
        i++;
      }
    }

    const content = fs.readFileSync(srcAbs);
    fs.writeFileSync(targetAbs, content);
    res.json({ ok: true, file: targetRel });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Delete a file */
router.post('/delete', (req, res) => {
  try {
    const { projectName, file } = req.body || {};
    if (!projectName || !file) return res.status(400).json({ error: 'Missing params' });

    const { abs } = resolveSafe(projectName, file);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: 'File not found' });
    if (!fs.statSync(abs).isFile()) return res.status(400).json({ error: 'Not a file' });

    fs.unlinkSync(abs);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
