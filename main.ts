// Entry bundler for Emberfall Vale: stages game/ and screenshots/ into the output directory
// and writes a deterministic dossier.json via vendor/makefun-game.ts.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const DOSSIER_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function syncDir(src: string, dest: string): void {
  if (existsSync(dest)) {
    rmSync(dest, { recursive: true, force: true });
  }
  mkdirSync(dest, { recursive: true });
  if (existsSync(src)) {
    cpSync(src, dest, { recursive: true });
  }
}

function main(): void {
  mkdirSync(outputDir, { recursive: true });
  syncDir(join(repoRoot, 'game'), join(outputDir, 'game'));
  syncDir(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));

  try {
    const dossierBytes = buildDossier(outputDir, DOSSIER_CAPS);
    writeFileSync(join(outputDir, 'dossier.json'), dossierBytes);
  } catch (err) {
    if (err instanceof DossierError) {
      const capTag = err.limit ? ` [${err.limit}]` : '';
      console.error(`main.ts: buildDossier refused output${capTag}: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

main();
