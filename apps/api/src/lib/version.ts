import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The app version from the root package.json (the same number the web app
 * shows in its footer), and the commit when known. Found by walking up from
 * this file, so it works from the source and from the built bundle alike.
 */
function readVersion(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i++) {
    const file = join(dir, 'package.json')
    if (existsSync(file)) {
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
        version?: string
        workspaces?: unknown
      }
      if (pkg.workspaces && pkg.version) return pkg.version
    }
    dir = dirname(dir)
  }
  return '0.0.0'
}

function readCommit(): string {
  if (process.env.APP_COMMIT) return process.env.APP_COMMIT.slice(0, 12)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return ''
  }
}

export const APP_VERSION = readVersion()
export const APP_COMMIT = readCommit()
/** e.g. "1.0.0 (649ee83)". */
export const APP_BUILD = APP_COMMIT ? `${APP_VERSION} (${APP_COMMIT})` : APP_VERSION
