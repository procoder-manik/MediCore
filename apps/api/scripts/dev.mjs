// Recompile on change and restart the server. Both children share this terminal.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const run = (args) => spawn(process.execPath, args, { stdio: 'inherit' });
run([tsc, '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput']);
run(['--env-file-if-exists=../../.env', '--watch', 'dist/main.js']);
