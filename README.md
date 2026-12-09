# Artifacts

Standalone HTML visuals published on GitHub Pages (`https://huseyinozturk.github.io/artifacts/`).

## Usage

```sh
# 1. Public (default)
node ~/artifacts/publish.mjs /path/to/page.html

# 2. Password-protected (AES-256-GCM + PBKDF2-SHA256 600k iterations, client-side Web Crypto)
node ~/artifacts/publish.mjs /path/to/page.html --lock

# 3. Password-protected + unlisted (omitted from index.html and artifacts.json)
node ~/artifacts/publish.mjs /path/to/page.html --lock --unlisted
```
