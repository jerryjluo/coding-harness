/**
 * Manages git worktrees for isolated feature development.
 *
 * Each feature gets its own worktree (a separate working directory with its own branch)
 * nested inside the feature's `.harness/<name>/worktree/` directory. This keeps the
 * main repository clean while the harness generates and evaluates code.
 */

import { exec as execCb } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { WorktreeInfo } from './types.js';

const exec = promisify(execCb);

/** Converts a string to a URL/branch-safe slug (lowercase, hyphens only). */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Returns a compact `YYYYMMDD-HHmm` timestamp for branch naming. */
function compactTimestamp(): string {
  const now = new Date();
  const date = now.toISOString().slice(0, 10).replace(/-/g, '');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${date}-${hours}${minutes}`;
}

/** Adds an entry to `.gitignore` if it's not already present. Creates the file if needed. */
async function ensureGitignoreEntry(repoDir: string, entry: string): Promise<void> {
  const gitignorePath = path.join(repoDir, '.gitignore');
  let content = '';
  try {
    content = await readFile(gitignorePath, 'utf-8');
  } catch {
    // No .gitignore yet
  }
  if (!content.split('\n').some((line) => line.trim() === entry)) {
    const newline = content.length > 0 && !content.endsWith('\n') ? '\n' : '';
    await writeFile(gitignorePath, content + newline + entry + '\n', 'utf-8');
  }
}

/** Creates, inspects, and cleans up git worktrees used during harness builds. */
export class WorktreeManager {
  /**
   * Creates a new git worktree for a feature.
   *
   * The worktree is placed at `<featureDir>/worktree/` on a new branch named
   * `harness/<slug>-<timestamp>` branching off `baseBranch`. Also ensures
   * `.harness` is listed in the worktree's `.gitignore`.
   *
   * @param repoPath - Absolute path to the main repository.
   * @param featureDir - Path to the feature's `.harness/<name>/` directory.
   * @param baseBranch - Branch to fork from (default: `main`).
   */
  async create(
    repoPath: string,
    featureDir: string,
    baseBranch: string = 'main',
  ): Promise<WorktreeInfo> {
    const featureName = path.basename(featureDir);
    const slug = slugify(featureName);
    const timestamp = compactTimestamp();
    const branch = `harness/${slug}-${timestamp}`;
    const worktreeDir = path.join(featureDir, 'worktree');

    await mkdir(featureDir, { recursive: true });

    await exec(
      `git worktree add ${JSON.stringify(worktreeDir)} -b ${JSON.stringify(branch)} ${JSON.stringify(baseBranch)}`,
      { cwd: repoPath },
    );

    // Ensure .harness is gitignored in the worktree so harness artifacts are never committed
    await ensureGitignoreEntry(worktreeDir, '.harness');

    return {
      path: worktreeDir,
      branch,
      repoPath,
      handoffDir: featureDir,
    };
  }

  /** Removes a worktree from disk and deletes its branch. Ignores missing branches. */
  async cleanup(worktreeInfo: WorktreeInfo): Promise<void> {
    try {
      await exec(
        `git worktree remove ${JSON.stringify(worktreeInfo.path)} --force`,
        { cwd: worktreeInfo.repoPath },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to remove worktree at ${worktreeInfo.path}: ${message}`);
    }

    try {
      await exec(
        `git branch -D ${JSON.stringify(worktreeInfo.branch)}`,
        { cwd: worktreeInfo.repoPath },
      );
    } catch {
      // Branch may already be deleted or merged; ignore
    }
  }

  /** Returns the current branch name for a given worktree path. */
  async getBranch(worktreePath: string): Promise<string> {
    const { stdout } = await exec('git rev-parse --abbrev-ref HEAD', {
      cwd: worktreePath,
    });
    return stdout.trim();
  }
}
