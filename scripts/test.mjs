import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
const dir = path.join(process.env.PHISHSCOPE_TEMP || os.tmpdir(), 'phishscope-qa')
await mkdir(dir, { recursive: true })
const target = path.join(dir, 'unit-tests.cjs')
await build({
  entryPoints: ['tests/engine.test.ts'],
  outfile: target,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  bundle: true,
  logLevel: 'warning',
})
const run = spawnSync(process.execPath, ['--test', '--test-reporter=spec', target], {
  cwd: process.cwd(),
  stdio: 'inherit',
})
if (run.error) throw run.error
process.exitCode = run.status ?? 1
