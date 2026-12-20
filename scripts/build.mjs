// Gera a pasta dist/ (é ela que você carrega no Chrome).
import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
await build({
  entryPoints: ['src/background.ts', 'src/content.ts', 'src/popup.ts', 'src/result.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome110',
  outdir: 'dist',
  logLevel: 'info',
});
