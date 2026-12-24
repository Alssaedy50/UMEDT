import fs from 'node:fs';
import path from 'node:path';

/**
 * Unified version bumper for UMEDT.
 * Updates versionName and versionCode atomically across all 4 version sources:
 * 1. package.json
 * 2. android/app/build.gradle
 * 3. android/app/build.gradle.kts
 * 4. src/services/dataPlatformService.ts
 *
 * Usage: npx tsx scripts/bump-version.ts 2.8.32
 */
const targetVersion = process.argv[2]?.trim();
if (!targetVersion || !/^\d+\.\d+\.\d+$/.test(targetVersion)) {
  console.error('Usage: npx tsx scripts/bump-version.ts <major.minor.patch> (e.g. 2.8.32)');
  process.exit(1);
}

const [major, minor, patch] = targetVersion.split('.').map(Number);
const targetCode = major * 10000 + minor * 100 + patch;
const rootDir = process.cwd();

function replaceInFile(relPath: string, replacers: Array<[RegExp, string]>): void {
  const fullPath = path.join(rootDir, relPath);
  const original = fs.readFileSync(fullPath, 'utf8');
  let updated = original;
  for (const [pattern, replacement] of replacers) {
    if (!pattern.test(updated)) {
      throw new Error(`Pattern ${pattern} not found in ${relPath}`);
    }
    updated = updated.replace(pattern, replacement);
  }
  fs.writeFileSync(fullPath, updated, 'utf8');
  console.log(`Updated ${relPath} -> ${targetVersion} (versionCode ${targetCode})`);
}

replaceInFile('package.json', [
  [/"version":\s*"\d+\.\d+\.\d+"/, `"version": "${targetVersion}"`]
]);

replaceInFile('android/app/build.gradle', [
  [/versionCode\s+\d+/, `versionCode ${targetCode}`],
  [/versionName\s+"\d+\.\d+\.\d+"/, `versionName "${targetVersion}"`]
]);

replaceInFile('android/app/build.gradle.kts', [
  [/versionCode\s*=\s*\d+/, `versionCode = ${targetCode}`],
  [/versionName\s*=\s*"\d+\.\d+\.\d+"/, `versionName = "${targetVersion}"`]
]);

replaceInFile('src/services/dataPlatformService.ts', [
  [/export const APP_VERSION = '\d+\.\d+\.\d+';/, `export const APP_VERSION = '${targetVersion}';`]
]);

console.log(`All 4 UMEDT version sources are now synchronized to v${targetVersion} (code ${targetCode}).`);
