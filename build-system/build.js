// Build a reproducible, readable MV3 ZIP with Node.js and Python's standard library.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const dist = path.join(__dirname, 'dist');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const worker = manifest.background.service_worker;
const popup = manifest.action.default_popup;
const files = new Set(['manifest.json', 'LICENSE', popup, worker, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]);
for (const [, name] of read(popup).matchAll(/(?:src|href)="([^"]+\.(?:css|js|png))"/g)) files.add(name);
for (const [, list] of read(worker).matchAll(/importScripts\(([^)]+)\)/g)) {
  for (const [, name] of list.matchAll(/['"]([^'"]+)['"]/g)) files.add(name);
}
for (const group of manifest.content_scripts) {
  for (const file of [...group.js, ...group.css]) files.add(file);
  new vm.Script(group.js.map(read).join('\n;\n'));
}
if (manifest.manifest_version !== 3 || !/^\d+(\.\d+){1,3}$/.test(manifest.version)) throw Error('Invalid manifest');
for (const name of files) {
  if (!/^(?:icons\/)?[a-zA-Z0-9_-]+(?:\.(?:js|html|css|json|png))?$/.test(name)) throw Error('Invalid file path');
  if (name.endsWith('.js')) new vm.Script(read(name), {filename:name});
}
fs.rmSync(dist,{recursive:true,force:true});
fs.mkdirSync(path.join(dist,'icons'),{recursive:true});
for (const file of files) fs.copyFileSync(path.join(root,file),path.join(dist,file));
const zip = path.join(__dirname,'ghl-utils-v'+manifest.version+'.zip');
execFileSync('python3', ['-c',`
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import sys
with ZipFile(sys.argv[1], 'w') as package:
    for path in sorted(Path('.').rglob('*')):
        if path.is_file():
            entry = ZipInfo(path.as_posix(), date_time=(2026,1,1,0,0,0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            package.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
`,zip],{cwd:dist});
const checksum = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
fs.writeFileSync(zip+'.sha256',checksum+'  '+path.basename(zip)+'\n');
console.log({zip,checksum,files:files.size});
