#!/usr/bin/env node
// Publish a standalone HTML artifact to GitHub Pages (public by default,
// or AES-256-GCM + PBKDF2-SHA256 password-encrypted with --lock).
//
// Usage:
//   node ~/artifacts/publish.mjs <path/to/file.html> [--slug name] [--title "Title"] [--lock] [--unlisted] [--no-push]
//
// Password for --lock can be entered interactively or passed via ARTIFACT_PASSWORD env var.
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
  console.error(
    'Usage: node ~/artifacts/publish.mjs <file.html> [--slug <name>] [--title "<title>"] [--lock] [--unlisted] [--no-push]',
  );
  process.exit(exitCode);
}

function parseArgs(argv) {
  const opts = { file: '', slug: '', title: '', lock: false, unlisted: false, push: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') usage(0);
    else if (arg === '--lock') opts.lock = true;
    else if (arg === '--unlisted') opts.unlisted = true;
    else if (arg === '--no-push') opts.push = false;
    else if (arg === '--slug' && argv[i + 1]) opts.slug = argv[++i];
    else if (arg === '--title' && argv[i + 1]) opts.title = argv[++i];
    else if (!arg.startsWith('-') && !opts.file) opts.file = arg;
    else usage(2);
  }
  if (!opts.file) usage(2);
  return opts;
}

function extractHtmlTitle(html, fallback) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? m[1].replace(/\s+/g, ' ').trim() : fallback;
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function promptPassword(promptText) {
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
  // Web Crypto AES-GCM expects ciphertext || authTag concatenated.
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
  const visible = items.filter((item) => !item.unlisted);
  const rows = visible.length
    ? visible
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

function git(...args) {
  const res = spawnSync('git', args, { cwd: REPO_DIR, stdio: 'inherit' });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const srcPath = path.resolve(opts.file);
  if (!fs.existsSync(srcPath)) {
    console.error(`File not found: ${srcPath}`);
    process.exit(1);
  }
  const rawHtml = fs.readFileSync(srcPath, 'utf8');
  const rawSlug = (opts.slug || path.basename(srcPath, path.extname(srcPath)))
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!rawSlug || rawSlug === 'index') {
    console.error('Invalid slug (must be non-empty and not "index").');
    process.exit(1);
  }
  const fileName = `${rawSlug}.html`;
  const title = opts.title || extractHtmlTitle(rawHtml, rawSlug);

  let outHtml = rawHtml;
  if (opts.lock) {
    const pw = await promptPassword('Parola girin: ');
    if (!pw || pw.length < 4) {
      console.error('Parola en az 4 karakter olmalıdır.');
      process.exit(1);
    }
    outHtml = encryptHtml(rawHtml, pw, title);
  }

  fs.writeFileSync(path.join(REPO_DIR, fileName), outHtml, 'utf8');

  const toAdd = [fileName];
  if (!opts.unlisted) {
    const manifest = fs.existsSync(MANIFEST_PATH) ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) : [];
    const updatedAt = new Date().toISOString().slice(0, 10);
    const next = [
      { file: fileName, title, locked: opts.lock, updatedAt },
      ...manifest.filter((item) => item.file !== fileName),
    ];
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
    fs.writeFileSync(INDEX_PATH, renderIndex(next), 'utf8');
    toAdd.push('artifacts.json', 'index.html');
  }

  git('add', ...toAdd);
  const status = spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: REPO_DIR });
  if (status.status !== 0) {
    git('commit', '-m', `Publish ${fileName}${opts.lock ? ' (locked)' : ''}`);
  }
  if (opts.push) {
    git('push', 'origin', 'main');
  }
  console.log(`\nURL: ${BASE_URL}/${fileName}`);
  if (opts.lock) console.log('Mod: AES-256-GCM parola korumalı (parola repo/git içine kaydedilmedi)');
  if (opts.unlisted) console.log('Listeleme: unlisted (index.html içinde görünmez)');
}

main();
