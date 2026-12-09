#!/usr/bin/env node
// Manage standalone HTML artifacts on GitHub Pages (public or AES-256-GCM password-locked).
//
// Commands:
//   node ~/artifacts/publish.mjs <file.html> [--slug name] [--title "Title"] [--lock] [--unlisted] [--password-stdin] [--no-push]
//   node ~/artifacts/publish.mjs list [--json]
//   node ~/artifacts/publish.mjs inspect <url-or-slug>
//   node ~/artifacts/publish.mjs lock <url-or-slug-or-file> [--unlisted] [--password-stdin] [--no-push]
//   node ~/artifacts/publish.mjs unlock <url-or-slug> [--password-stdin] [--no-push]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_DIR = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(REPO_DIR, 'artifacts.json');
const INDEX_PATH = path.join(REPO_DIR, 'index.html');
const BASE_URL = 'https://huseyinozturk.github.io/artifacts';
const PBKDF2_ITERS = 600_000;

function usage(exitCode = 2) {
  console.error([
    'Usage:',
    '  node ~/artifacts/publish.mjs <file.html> [--slug <name>] [--title "<title>"] [--lock] [--unlisted] [--password-stdin] [--no-push]',
    '  node ~/artifacts/publish.mjs list [--json]',
    '  node ~/artifacts/publish.mjs inspect <url-or-slug>',
    '  node ~/artifacts/publish.mjs lock <url-or-slug-or-file> [--unlisted] [--password-stdin] [--no-push]',
    '  node ~/artifacts/publish.mjs unlock <url-or-slug> [--password-stdin] [--no-push]',
  ].join('\n'));
  process.exit(exitCode);
}

function parseArgs(argv) {
  let command = 'publish';
  const rest = [...argv];
  if (rest[0] === 'list' || rest[0] === 'inspect' || rest[0] === 'lock' || rest[0] === 'unlock') {
    command = rest.shift();
  }
  const opts = {
    command,
    target: '',
    slug: '',
    title: '',
    lock: command === 'lock',
    unlisted: false,
    json: false,
    passwordStdin: false,
    push: true,
  };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--help' || arg === '-h') usage(0);
    else if (arg === '--lock') opts.lock = true;
    else if (arg === '--unlisted') opts.unlisted = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--password-stdin') opts.passwordStdin = true;
    else if (arg === '--no-push') opts.push = false;
    else if (arg === '--slug' && rest[i + 1]) opts.slug = rest[++i];
    else if (arg === '--title' && rest[i + 1]) opts.title = rest[++i];
    else if (!arg.startsWith('-') && !opts.target) opts.target = arg;
    else usage(2);
  }
  if (command !== 'list' && !opts.target) usage(2);
  return opts;
}

function sanitizeSlug(raw) {
  const s = raw.toLowerCase().replace(/\.html$/i, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!s || s === 'index') return '';
  return s;
}

function resolveTarget(target, explicitSlug = '') {
  const trimmed = target.trim();
  // 1) Local file path that exists on disk
  const resolvedLocal = path.resolve(trimmed);
  if (fs.existsSync(resolvedLocal) && fs.statSync(resolvedLocal).isFile()) {
    const slug = sanitizeSlug(explicitSlug || path.basename(resolvedLocal, path.extname(resolvedLocal)));
    return { kind: 'local', localPath: resolvedLocal, slug, fileName: slug ? `${slug}.html` : '' };
  }
  // 2) URL (GitHub Pages or GitHub repo blob/raw URL) or bare slug / filename
  let candidate = trimmed;
  try {
    const u = new URL(trimmed);
    const parts = u.pathname.split('/').filter(Boolean);
    candidate = decodeURIComponent(parts[parts.length - 1] || '');
  } catch {
    candidate = path.basename(trimmed);
  }
  const slug = sanitizeSlug(explicitSlug || candidate);
  const fileName = slug ? `${slug}.html` : '';
  const repoFile = fileName ? path.join(REPO_DIR, fileName) : '';
  return { kind: 'repo', repoFile, slug, fileName };
}

function extractHtmlTitle(html, fallback) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? m[1].replace(/\s+/g, ' ').trim() : fallback;
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function parseEncryptedHtml(html) {
  const saltM = /const SALT = "([A-Za-z0-9+/=]+)";/.exec(html);
  const ivM = /const IV = "([A-Za-z0-9+/=]+)";/.exec(html);
  const payloadM = /const PAYLOAD = "([A-Za-z0-9+/=]+)";/.exec(html);
  const itersM = /const ITERS = (\d+);/.exec(html);
  if (!saltM || !ivM || !payloadM || !itersM) return null;
  return {
    salt: Buffer.from(saltM[1], 'base64'),
    iv: Buffer.from(ivM[1], 'base64'),
    payload: Buffer.from(payloadM[1], 'base64'),
    iters: Number(itersM[1]),
  };
}

function decryptHtml(html, password) {
  const parsed = parseEncryptedHtml(html);
  if (!parsed) throw new Error('Bu dosya şifreli bir artifact değil.');
  if (parsed.payload.length < 16) throw new Error('Şifreli veri bozuk.');
  const ciphertext = parsed.payload.subarray(0, parsed.payload.length - 16);
  const authTag = parsed.payload.subarray(parsed.payload.length - 16);
  const key = crypto.pbkdf2Sync(password, parsed.salt, parsed.iters, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, parsed.iv);
  decipher.setAuthTag(authTag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Parola hatalı.');
  }
}

function readPassword(opts, promptText) {
  if (opts.passwordStdin) {
    const data = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '');
    return Promise.resolve(data);
  }
  if (process.env.ARTIFACT_PASSWORD) {
    return Promise.resolve(process.env.ARTIFACT_PASSWORD);
  }
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (str) => {
      if (str.startsWith(promptText)) rl.output.write(promptText);
    };
    rl.question(promptText, (answer) => {
      rl.output.write('\n');
      rl.close();
      resolve(answer);
    });
  });
}

function encryptHtml(plaintextHtml, password, title) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERS, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextHtml, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([encrypted, tag]).toString('base64');
  const saltB64 = salt.toString('base64');
  const ivB64 = iv.toString('base64');
  const safeTitle = escapeHtml(title);

  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>${safeTitle} — Korumalı Sayfa</title>
<style>
  :root {
    --bg: #f6f7fb; --card: #ffffff; --fg: #14161a; --muted: #64748b;
    --border: #dfe3ec; --accent: #4f46e5; --err: #dc2626;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0d0f14; --card: #141821; --fg: #eceef4; --muted: #9aa3b2;
      --border: #272f40; --accent: #818cf8; --err: #f87171;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 20px;
    background: var(--bg); color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .card {
    width: 100%; max-width: 390px; background: var(--card); border: 1px solid var(--border);
    border-radius: 14px; padding: 24px; box-shadow: 0 12px 36px rgba(0,0,0,0.12);
  }
  h1 { margin: 0 0 6px; font-size: 17px; }
  p { margin: 0 0 18px; font-size: 13px; color: var(--muted); line-height: 1.45; }
  label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; }
  input {
    width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--bg); color: var(--fg); font-size: 14px; outline: none;
  }
  input:focus { border-color: var(--accent); }
  button {
    margin-top: 12px; width: 100%; padding: 10px 14px; border: 0; border-radius: 8px;
    background: var(--accent); color: #fff; font-size: 14px; font-weight: 600; cursor: pointer;
  }
  button:disabled { opacity: 0.6; cursor: wait; }
  .err { margin-top: 10px; font-size: 12.5px; color: var(--err); min-height: 18px; }
</style>
</head>
<body>
<form class="card" id="f">
  <h1>${safeTitle}</h1>
  <p>Bu sayfa AES-256-GCM ile şifrelenmiştir. Görüntülemek için parolayı girin.</p>
  <label for="pw">Parola</label>
  <input id="pw" type="password" autocomplete="current-password" required autofocus />
  <button id="btn" type="submit">Kilidi Aç</button>
  <div class="err" id="err" role="alert"></div>
</form>
<script>
  const SALT = "${saltB64}";
  const IV = "${ivB64}";
  const PAYLOAD = "${payload}";
  const ITERS = ${PBKDF2_ITERS};
  const b64ToBytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  document.getElementById("f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("btn");
    const err = document.getElementById("err");
    const pw = document.getElementById("pw").value;
    err.textContent = "";
    btn.disabled = true;
    btn.textContent = "Çözülüyor...";
    try {
      const baseKey = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]
      );
      const aesKey = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: b64ToBytes(SALT), iterations: ITERS, hash: "SHA-256" },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
      );
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: b64ToBytes(IV) },
        aesKey,
        b64ToBytes(PAYLOAD)
      );
      const html = new TextDecoder().decode(plain);
      document.open();
      document.write(html);
      document.close();
    } catch {
      err.textContent = "Parola hatalı.";
      btn.disabled = false;
      btn.textContent = "Kilidi Aç";
    }
  });
</script>
</body>
</html>
`;
}

function renderIndex(items) {
  const rows = items.length
    ? items
        .map(
          (item) => `      <a class="item" href="./${encodeURIComponent(item.file)}">
        <div class="item-top">
          <span class="item-title">${escapeHtml(item.title)}</span>
          <span class="badge ${item.locked ? 'b-lock' : 'b-pub'}">${item.locked ? 'Şifreli' : 'Public'}</span>
        </div>
        <div class="item-meta">${escapeHtml(item.file)} · ${escapeHtml(item.updatedAt)}</div>
      </a>`,
        )
        .join('\n')
    : '      <p class="empty">Henüz listelenmiş bir sayfa yok.</p>';

  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Artifacts — huseyinozturk</title>
<style>
  :root {
    --bg: #f8f9fb; --card: #ffffff; --fg: #14161a; --muted: #5b6270;
    --border: #dfe3ec; --accent: #4f46e5; --pub: #15803d; --lock: #b45309;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0d0f14; --card: #141821; --fg: #eceef4; --muted: #9aa3b2;
      --border: #272f40; --accent: #818cf8; --pub: #34d399; --lock: #fbbf24;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .wrap { max-width: 720px; margin: 0 auto; padding: 36px 20px; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  .sub { margin: 0 0 22px; color: var(--muted); font-size: 13.5px; }
  .list { display: flex; flex-direction: column; gap: 10px; }
  .item {
    display: block; text-decoration: none; color: inherit;
    background: var(--card); border: 1px solid var(--border);
    border-radius: 10px; padding: 14px 16px; transition: border-color 0.15s;
  }
  .item:hover { border-color: var(--accent); }
  .item-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .item-title { font-weight: 700; font-size: 14.5px; }
  .item-meta { margin-top: 4px; font-size: 12px; color: var(--muted); font-family: ui-monospace, Menlo, monospace; }
  .badge { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; border: 1px solid currentColor; }
  .b-pub { color: var(--pub); }
  .b-lock { color: var(--lock); }
  .empty { color: var(--muted); font-size: 13.5px; }
</style>
</head>
<body>
  <main class="wrap">
    <h1>Artifacts</h1>
    <p class="sub">Paylaşılan bağımsız HTML diyagramları ve görsel akışlar.</p>
    <div class="list">
${rows}
    </div>
  </main>
</body>
</html>
`;
}

function loadManifest() {
  return fs.existsSync(MANIFEST_PATH) ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) : [];
}

function updateIndexAndStage(fileName, entry, removeFromList) {
  const toAdd = [fileName];
  const manifest = loadManifest();
  const filtered = manifest.filter((item) => item.file !== fileName);
  const next = removeFromList ? filtered : [entry, ...filtered];
  if (!removeFromList || filtered.length !== manifest.length) {
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
    fs.writeFileSync(INDEX_PATH, renderIndex(next), 'utf8');
    toAdd.push('artifacts.json', 'index.html');
  }
  return toAdd;
}

function git(...args) {
  const res = spawnSync('git', args, { cwd: REPO_DIR, encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error((res.stderr || res.stdout || `git ${args.join(' ')} failed`).trim());
  }
  return res.stdout;
}

function commitAndPush(toAdd, message, push) {
  git('add', ...toAdd);
  const diff = spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: REPO_DIR });
  if (diff.status !== 0) {
    git('commit', '-m', message);
  }
  if (push) {
    git('push', 'origin', 'main');
  }
}

function listAllArtifacts() {
  const manifest = loadManifest();
  const listedSet = new Set(manifest.map((m) => m.file));
  const files = fs
    .readdirSync(REPO_DIR)
    .filter((f) => f.endsWith('.html') && f !== 'index.html')
    .sort();
  return files.map((file) => {
    const full = path.join(REPO_DIR, file);
    const html = fs.readFileSync(full, 'utf8');
    const stat = fs.statSync(full);
    const locked = parseEncryptedHtml(html) !== null;
    const listed = listedSet.has(file);
    const slug = file.replace(/\.html$/i, '');
    const title = extractHtmlTitle(html, slug).replace(/\s*—\s*Korumalı Sayfa$/, '');
    return {
      file,
      slug,
      title,
      url: `${BASE_URL}/${file}`,
      locked,
      listed,
      updatedAt: stat.mtime.toISOString().slice(0, 10),
    };
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.command === 'list') {
    const items = listAllArtifacts();
    if (opts.json) {
      console.log(JSON.stringify(items, null, 2));
      return;
    }
    if (!items.length) {
      console.log('(Henüz yayınlanmış HTML yok)');
      return;
    }
    for (const item of items) {
      const status = item.locked
        ? item.listed
          ? '[ŞİFRELİ]'
          : '[ŞİFRELİ · LİSTE DIŞI]'
        : item.listed
          ? '[PUBLIC]'
          : '[PUBLIC · LİSTE DIŞI]';
      console.log(`${status} ${item.file} — ${item.url}`);
    }
    return;
  }

  const resolved = resolveTarget(opts.target, opts.slug);

  if (opts.command === 'inspect') {
    if (!resolved.slug) {
      console.log(JSON.stringify({ exists: false, error: 'Geçersiz link veya dosya adı.' }));
      return;
    }
    const repoPath = path.join(REPO_DIR, resolved.fileName);
    if (!fs.existsSync(repoPath)) {
      console.log(JSON.stringify({ exists: false, slug: resolved.slug, file: resolved.fileName, url: `${BASE_URL}/${resolved.fileName}` }));
      return;
    }
    const html = fs.readFileSync(repoPath, 'utf8');
    const locked = parseEncryptedHtml(html) !== null;
    const title = extractHtmlTitle(html, resolved.slug).replace(/\s*—\s*Korumalı Sayfa$/, '');
    console.log(JSON.stringify({ exists: true, slug: resolved.slug, file: resolved.fileName, locked, title, url: `${BASE_URL}/${resolved.fileName}` }));
    return;
  }

  if (opts.command === 'unlock') {
    if (!resolved.slug) throw new Error('Geçersiz link veya dosya adı.');
    const repoPath = path.join(REPO_DIR, resolved.fileName);
    if (!fs.existsSync(repoPath)) throw new Error(`Yayınlı dosya bulunamadı: ${resolved.fileName}`);
    const currentHtml = fs.readFileSync(repoPath, 'utf8');
    if (!parseEncryptedHtml(currentHtml)) {
      throw new Error(`${resolved.fileName} zaten şifresiz (Public) durumda.`);
    }
    const pw = await readPassword(opts, 'Mevcut parolayı girin: ');
    if (!pw) throw new Error('Parola boş olamaz.');
    const plainHtml = decryptHtml(currentHtml, pw);
    const title = opts.title || extractHtmlTitle(plainHtml, resolved.slug);
    fs.writeFileSync(repoPath, plainHtml, 'utf8');
    const updatedAt = new Date().toISOString().slice(0, 10);
    const toAdd = updateIndexAndStage(resolved.fileName, { file: resolved.fileName, title, locked: false, updatedAt }, false);
    commitAndPush(toAdd, `Unlock ${resolved.fileName} (public)`, opts.push);
    console.log(`${BASE_URL}/${resolved.fileName}`);
    return;
  }

  // publish or lock
  if (!resolved.slug) throw new Error('Geçersiz dosya adı / slug.');
  const srcPath = resolved.kind === 'local' ? resolved.localPath : resolved.repoFile;
  if (!fs.existsSync(srcPath)) throw new Error(`Dosya bulunamadı: ${opts.target}`);
  const rawHtml = fs.readFileSync(srcPath, 'utf8');
  if (opts.lock && parseEncryptedHtml(rawHtml)) {
    throw new Error(`${resolved.fileName} zaten şifreli durumda.`);
  }
  const title = opts.title || extractHtmlTitle(rawHtml, resolved.slug);

  let outHtml = rawHtml;
  if (opts.lock) {
    const pw = await readPassword(opts, 'Yeni parola girin: ');
    if (!pw || pw.length < 4) throw new Error('Parola en az 4 karakter olmalıdır.');
    outHtml = encryptHtml(rawHtml, pw, title);
  }

  fs.writeFileSync(path.join(REPO_DIR, resolved.fileName), outHtml, 'utf8');
  const updatedAt = new Date().toISOString().slice(0, 10);
  const toAdd = updateIndexAndStage(
    resolved.fileName,
    { file: resolved.fileName, title, locked: opts.lock, updatedAt },
    opts.unlisted,
  );
  commitAndPush(toAdd, `${opts.lock ? 'Lock' : 'Publish'} ${resolved.fileName}`, opts.push);
  console.log(`${BASE_URL}/${resolved.fileName}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
