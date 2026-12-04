import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createZstdDecompress } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { Arch } from 'builder-util';

// SHA-256 digests of the compressed executables published on the tagged OpenAI release.
const tag = 'rust-v0.174.0';
const assets = {
  'darwin-arm64': ['codex-aarch64-apple-darwin.zst', '1cb22721b1b93cdee08c0df331adc01754b64bad5076aad61486062ac903ef3f'],
  'darwin-x64': ['codex-x86_64-apple-darwin.zst', 'df1643529f021c688a1b0a566c65015451ca8f78fc2f8d6740c1ebf442c1a6bc'],
  'win32-x64': ['codex-x86_64-pc-windows-msvc.exe.zst', 'e3f4f8e67c6f44fe3b7c647b2e88f6c65e8533d7983ff4206e6ebc938f6972c4'],
};

export default async function beforePack({ electronPlatformName, arch, packager }) {
  if (!['darwin', 'win32'].includes(electronPlatformName)) return;
  const target = `${electronPlatformName}-${Arch[arch]}`;
  if (!assets[target]) throw new Error(`Missing Codex distribution for ${target}.`);
  const [name, digest] = assets[target];
  const dir = join(packager.projectDir, 'desktop-build', 'codex', target);
  await mkdir(dir, { recursive: true });
  const scratch = await mkdtemp(join(tmpdir(), 'roast-codex-'));
  try {
    const archive = join(scratch, name);
    execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--fail', '--location', '--silent', '--show-error', '--retry', '3', '--output', archive,
      `https://github.com/openai/codex/releases/download/${tag}/${name}`]);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    if (hash.digest('hex') !== digest) throw new Error(`Unexpected SHA-256 for ${name}.`);
    const binary = join(dir, electronPlatformName === 'win32' ? 'codex.exe' : 'codex');
    await pipeline(createReadStream(archive), createZstdDecompress(), createWriteStream(binary + '.part'));
    await chmod(binary + '.part', 0o755);
    await rename(binary + '.part', binary);
    for (const file of ['LICENSE', 'NOTICE']) await copyFile(join(packager.projectDir, 'apps', 'desktop', 'vendor', 'codex', file), join(dir, file));
  } finally { await rm(scratch, { recursive: true, force: true }); }
}
