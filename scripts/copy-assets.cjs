const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const srcDir = path.join(projectRoot, 'src', 'redis', 'scripts');
const destDir = path.join(projectRoot, 'dist', 'redis', 'scripts');

const luaFiles = fs.readdirSync(srcDir).filter((f) => f.endsWith('.lua'));

fs.mkdirSync(destDir, { recursive: true });

for (const file of luaFiles) {
  fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
  console.log(`copied ${file}`);
}