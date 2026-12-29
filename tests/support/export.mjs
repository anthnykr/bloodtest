import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

export function exportPreview(input, output, root) {
  const args = ['export', input, '--output', output, '--json']
  if (root) args.push('--root', root)
  return JSON.parse(execFileSync(join(import.meta.dirname, '../../bloodtest'), args, { encoding: 'utf8' }))
}
