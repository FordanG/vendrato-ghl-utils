# Packaging

Run `node build-system/build.js` from the project root with Node 22 and Python 3. No npm install is needed. The build validates the manifest scripts and copies the runtime files, readable and unmodified, to `build-system/dist/`. It writes the versioned ZIP and SHA-256 checksum to this folder. See the [project README](../README.md) for installation and tests.
