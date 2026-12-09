# Artifacts

Standalone HTML visuals published on GitHub Pages (`https://huseyinozturk.github.io/artifacts/`).

## Usage

```sh
# 1. Publish public (default)
node ~/artifacts/publish.mjs /path/to/page.html

# 2. Publish password-protected (AES-256-GCM + PBKDF2-SHA256 600k iterations, client-side Web Crypto)
node ~/artifacts/publish.mjs /path/to/page.html --lock

# 3. Lock an already-published page by URL or slug (optionally --unlisted to omit from index.html)
node ~/artifacts/publish.mjs lock https://huseyinozturk.github.io/artifacts/v2-pipeline-flow.html

# 4. Unlock a locked page back to public (requires existing password)
node ~/artifacts/publish.mjs unlock https://huseyinozturk.github.io/artifacts/v2-pipeline-flow.html
```
