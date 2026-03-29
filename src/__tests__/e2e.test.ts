import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';

const RUN_E2E = process.env.RUN_E2E === '1';

describe.skipIf(!RUN_E2E)('E2E smoke test', () => {
  let fixtureDir: string;

  beforeAll(async () => {
    // Build the project first so dist/cli.js is up to date
    execSync('npm run build', { cwd: process.cwd(), stdio: 'pipe' });

    // Create a tiny fixture git repo
    fixtureDir = await mkdtemp(join(tmpdir(), 'harness-e2e-'));
    execSync('git init', { cwd: fixtureDir });
    execSync('git config user.email "test@test.com"', { cwd: fixtureDir });
    execSync('git config user.name "Test"', { cwd: fixtureDir });
    execSync('git commit --allow-empty -m "init"', { cwd: fixtureDir });

    // Create a minimal source file
    await writeFile(
      join(fixtureDir, 'index.ts'),
      'export const hello = "world";\n',
    );
    execSync('git add -A && git commit -m "add index"', { cwd: fixtureDir });
  }, 60_000);

  afterAll(async () => {
    if (fixtureDir) {
      await rm(fixtureDir, { recursive: true, force: true });
    }
  });

  it(
    'runs the full pipeline and creates .harness artifacts',
    () => {
      const cliPath = join(process.cwd(), 'dist', 'cli.js');

      // Run with a trivial feature, 1 cycle, no worktree for simplicity
      execSync(
        [
          `node ${cliPath} run`,
          `-p ${fixtureDir}`,
          `-f "Add a greet() function that returns hello world"`,
          `-m 1`,
          `--no-worktree`,
        ].join(' '),
        {
          timeout: 300_000,
          encoding: 'utf-8',
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env },
        },
      );

      // .harness directory should exist
      const harnessDir = join(fixtureDir, '.harness');
      expect(existsSync(harnessDir)).toBe(true);

      // At least one feature directory should exist inside .harness
      const entries = readdirSync(harnessDir);
      const featureDirs = entries.filter(
        (e) => e !== 'project.md' && !e.startsWith('.'),
      );
      expect(featureDirs.length).toBeGreaterThanOrEqual(1);

      // The feature directory should contain planning artifacts
      const featureDir = join(harnessDir, featureDirs[0]);
      expect(existsSync(join(featureDir, 'feature-contract.md'))).toBe(true);
      expect(existsSync(join(featureDir, 'design-doc.md'))).toBe(true);
      expect(existsSync(join(featureDir, 'behavioral-spec.md'))).toBe(true);
      expect(existsSync(join(featureDir, 'run-log.md'))).toBe(true);
    },
    300_000,
  );
});
