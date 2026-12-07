// Empaqueta la interfaz (web/) y el puente con Android (src/bridge) en la carpeta www/
import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync, existsSync } from 'node:fs';

rmSync('www', { recursive: true, force: true });
mkdirSync('www', { recursive: true });
cpSync('web', 'www', { recursive: true });
if (existsSync('config')) cpSync('config', 'www', { recursive: true });
await build({
  entryPoints: ['src/bridge/index.js'], bundle: true, format: 'iife', platform: 'browser',
  target: 'chrome90', minify: true, outfile: 'www/android-bridge.js', legalComments: 'none'
});
console.log('www/ listo');
