#!/usr/bin/env node
import { cp, lstat, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.length !== 3) {
  console.error('Usage: bcdice-wasm-copy-assets <new output directory>');
  process.exitCode = 2;
} else {
  const destination = resolve(process.argv[2]);
  try {
    try {
      await lstat(destination);
      throw new Error(`Output already exists: ${destination}. Use a new versioned directory or remove it as part of your app build.`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const source = fileURLToPath(new URL('../dist/assets/', import.meta.url));
    await lstat(source);
    await mkdir(dirname(destination), {recursive: true});
    await cp(source, destination, {recursive: true, errorOnExist: true, force: false});
    console.log(`BCDice static assets copied to ${destination}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
