# Vite Production Bundle & Large-Chunk Architectural Classification

**Command Verified:** `npm run build` (`vite build`, see `validation/web/build.txt`)  
**TypeScript Check:** `npm run lint` (`tsc --noEmit` — 0 errors, see `validation/web/lint.txt`)  
**Automated Tests:** `npm test` (30 test files, 272 tests passed, see `validation/web/test.txt`)

## Production Output Inventory (`dist/`)

- `dist/index.html` — `0.76 kB` (`gzip: 0.36 kB`)
- `dist/assets/index-*.css` — `85.66 kB` (`gzip: 18.70 kB`)
- `dist/assets/purify.es-*.js` — `30.46 kB` (`gzip: 12.16 kB`, dynamic import)
- `dist/assets/index.es-*.js` — `151.41 kB` (`gzip: 48.89 kB`, dynamic import)
- `dist/assets/html2canvas-*.js` — `199.22 kB` (`gzip: 46.48 kB`, dynamic import)
- `dist/assets/index-*.js` — `8,592.25 kB` (`gzip: 1,536.54 kB`, primary entry bundle)

## Classification of the `> 500 kB` Vite Reporter Notice

1. **Intentional Offline-First Requirement:**  
   `android-expo/scripts/bundle-webapp.mjs` packages the built application into a standalone `android-expo/assets/webapp/index.html` (`8,479.2 KB`) by inlining root CSS `<link>` and `<script type="module" src="...">` tags directly from `dist/index.html`. Splitting core application code into arbitrary external async vendor chunks would prevent `bundle-webapp.mjs` from running 100% offline inside Android WebView (`https://bqqu.local/`) when external `/assets/...` requests are intercepted or unavailable.
2. **Offline Payload Composition:**  
   The single entry bundle intentionally embeds offline Oromia reference hierarchies (regions, 21 zones, 317 woredas, 6,920 kebeles), embedded fonts/CSS, Recharts, Leaflet offline vector rendering, and client PDF/Excel generation helpers so rural woreda and kebele devices operate with zero internet dependency.
3. **Verdict:** **Architectural / Non-Defect Notice (Documented).** Deferred web-only vendor splitting remains an optional post-release enhancement for hosted browser deployments and does not block release.
