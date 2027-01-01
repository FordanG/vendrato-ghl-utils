# GHL Utils website

This directory contains the source for [ghlutils.com](https://ghlutils.com/). The extension manifest supplies the download version. The website build creates the extension ZIP and checks its SHA-256, version and license before including it.

Use Node 22+ and Python 3.9+ from this directory. No npm install is needed.

- Run `npm test` to rebuild and check links, anchors, sitemap coverage, structured data, file hashes and download targets.
- Run `npm run dev` to preview the site at <http://127.0.0.1:48732/>. The local server supports clean page URLs and the custom 404. Check Netlify redirects and cache headers on a deployment preview.
- Edit the shared header and footer in `layout.html`. Each entry in `pages.json` has a matching HTML fragment in `pages/`. Adding a topic gives the article visible breadcrumbs and structured article data. Link new pages from the guide or homepage.
- The build only ships named assets and pages. Keep the allowlist in `scripts/build.py` current. Use the original path in markup and the build will add a content hash. The demo and reference search run in the browser. Analytics only loads on the production hostname.
- For a release, update the extension version and release notes together. Add the previous release to the historical downloads in the build script. Keep published versioned ZIPs and their checksums immutable.

Publishing is separate from merging. Use this directory as the site base and publish only `public/` on Netlify. Compare the downloaded ZIP with the GitHub release checksum after publishing. The included domain setup screenshot uses a synthetic agency in the isolated extension tests.
