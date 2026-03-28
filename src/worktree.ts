import { exec as execCb } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import type { WorktreeInfo } from './types.js';

const exec = promisify(execCb);

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function compactTimestamp(): string {
  const now = new Date();
  const date = now.toISOString().slice(0, 10).replace(/-/g, '');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${date}-${hours}${minutes}`;
}

export class WorktreeManager {
  async create(
    repoPath: string,
    featureName: string,
    baseBranch: string = 'main',
  ): Promise<WorktreeInfo> {
    const slug = slugify(featureName);
    const timestamp = compactTimestamp();
    const branch = `harness/${slug}-${timestamp}`;
    const worktreeDir = path.resolve(repoPath, '..', '.harness-worktrees', `${slug}-${timestamp}`);

    await exec(
      `git worktree add ${JSON.stringify(worktreeDir)} -b ${JSON.stringify(branch)} ${JSON.stringify(baseBranch)}`,
      { cwd: repoPath },
    );

    const handoffDir = path.join(worktreeDir, '.handoff');
    await mkdir(handoffDir, { recursive: true });

    return {
      path: worktreeDir,
      branch,
      repoPath,
      handoffDir,
    };
  }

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

  async getBranch(worktreePath: string): Promise<string> {
    const { stdout } = await exec('git rev-parse --abbrev-ref HEAD', {
      cwd: worktreePath,
    });
    return stdout.trim();
  }
}
