import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentRunResult } from '../agents/base.js';

// ---------------------------------------------------------------------------
// Hoisted helpers (available inside vi.mock factories)
// ---------------------------------------------------------------------------
const { cannedResult, mockWriteHandoffFiles } = vi.hoisted(() => {
  const cannedResult = (
    agent: 'init' | 'planner' | 'generator' | 'evaluator' = 'generator',
    costUSD = 0.01,
  ): AgentRunResult => ({
    messages: [],
    usage: {
      agent,
      model: 'test-model',
      inputTokens: 100,
      outputTokens: 50,
      costUSD,
      durationMs: 1000,
    },
    lastAssistantMessage: 'Done.',
  });

  // Helper to write handoff files that the orchestrator expects to find
  const mockWriteHandoffFiles = async (handoffDir: string, verdict: string) => {
    const { mkdir, writeFile } = await import('node:fs/promises');
    await mkdir(handoffDir, { recursive: true });
    await writeFile(join(handoffDir, 'feature-contract.md'), '# Contract\nBuild it.');
    await writeFile(join(handoffDir, 'design-doc.md'), '# Design\nDetails.');
    await writeFile(join(handoffDir, 'behavioral-spec.md'), '# Spec\nBehavior.');
    await writeFile(join(handoffDir, 'self-eval.md'), '# Self Eval\nAll good.');
    await writeFile(join(handoffDir, 'eval-report.md'), `## Verdict\n${verdict}`);
  };

  return { cannedResult, mockWriteHandoffFiles };
});

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------
vi.mock('../agents/init.js', () => ({
  runInitAgent: vi.fn(),
}));

vi.mock('../agents/planner.js', () => ({
  runPlannerAgent: vi.fn(),
}));

vi.mock('../agents/generator.js', () => ({
  runGeneratorAgent: vi.fn(),
}));

vi.mock('../agents/evaluator.js', () => ({
  runEvaluatorAgent: vi.fn(),
}));

vi.mock('../names.js', () => ({
  generateFeatureName: vi.fn().mockReturnValue('2026-03-28_120000-bold-calm-falcon'),
}));

vi.mock('../worktree.js', () => ({
  WorktreeManager: vi.fn().mockImplementation(() => ({
    create: vi.fn(),
    cleanup: vi.fn(),
    getBranch: vi.fn(),
  })),
}));

// Mock child_process for git commands used by orchestrator
vi.mock('node:child_process', () => ({
  exec: vi.fn((_cmd: string, _opts: unknown, cb?: Function) => {
    // Handle both (cmd, cb) and (cmd, opts, cb) signatures
    const callback = cb ?? _opts;
    if (typeof callback === 'function') {
      callback(null, { stdout: 'main\n', stderr: '' });
    }
  }),
}));

// ---------------------------------------------------------------------------
// Imports (after mocks are declared)
// ---------------------------------------------------------------------------
import { plan, build, run } from '../orchestrator.js';
import { runInitAgent } from '../agents/init.js';
import { runPlannerAgent } from '../agents/planner.js';
import { runGeneratorAgent } from '../agents/generator.js';
import { runEvaluatorAgent } from '../agents/evaluator.js';
import { DEFAULTS } from '../types.js';

// ---------------------------------------------------------------------------
// Test setup
// ---------------------------------------------------------------------------
let projectDir: string;
let configPath: string;

beforeEach(async () => {
  projectDir = await mkdtemp(join(tmpdir(), 'harness-test-orch-'));
  configPath = join(projectDir, DEFAULTS.HARNESS_DIR, DEFAULTS.PROJECT_CONFIG_FILE);
  // Create the .harness dir and a project.md so orchestrator finds it
  await mkdir(join(projectDir, DEFAULTS.HARNESS_DIR), { recursive: true });
  await writeFile(configPath, '# Test Project\nA test project.');

  // Reset all mocks
  vi.mocked(runInitAgent).mockReset();
  vi.mocked(runPlannerAgent).mockReset();
  vi.mocked(runGeneratorAgent).mockReset();
  vi.mocked(runEvaluatorAgent).mockReset();
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('plan()', () => {
  it('returns correct structure with feature name and paths', async () => {
    vi.mocked(runPlannerAgent).mockResolvedValue(cannedResult('planner', 0.02));

    const result = await plan({ projectDir });

    expect(result.featureName).toBe('2026-03-28_120000-bold-calm-falcon');
    expect(result.contractPath).toContain('.harness/2026-03-28_120000-bold-calm-falcon/feature-contract.md');
    expect(result.designDocPath).toContain('design-doc.md');
    expect(result.behavioralSpecPath).toContain('behavioral-spec.md');
    expect(result.costUSD).toBe(0.02);
  });

  it('throws when no projectDir is provided', async () => {
    await expect(plan({})).rejects.toThrow('No project directory provided');
  });

  it('passes featureDescription to the planner agent', async () => {
    vi.mocked(runPlannerAgent).mockResolvedValue(cannedResult('planner'));

    await plan({ projectDir, featureDescription: 'Add a login page' });

    const callArgs = vi.mocked(runPlannerAgent).mock.calls[0][0];
    expect(callArgs.featureDescription).toBe('Add a login page');
  });
});

describe('build()', () => {
  const handoffDir = () => join(projectDir, '.harness', 'test-feature');

  it('passes on first cycle when evaluator returns PASS', async () => {
    const hDir = handoffDir();
    // Pre-seed the handoff files that the planner would have created
    await mockWriteHandoffFiles(hDir, 'PASS');

    vi.mocked(runGeneratorAgent).mockResolvedValue(cannedResult('generator', 0.05));
    vi.mocked(runEvaluatorAgent).mockResolvedValue(cannedResult('evaluator', 0.03));

    const result = await build({
      projectDir,
      handoffDir: hDir,
      maxCycles: 3,
      useWorktree: false,
    });

    expect(result.success).toBe(true);
    expect(result.verdict).toBe('PASS');
    expect(result.totalCycles).toBe(1);
    expect(result.cycles).toHaveLength(1);
    expect(result.cycles[0].verdict).toBe('PASS');
  });

  it('retries on FAIL and passes on second cycle', async () => {
    const hDir = handoffDir();
    await mockWriteHandoffFiles(hDir, 'FAIL');

    let evalCallCount = 0;
    vi.mocked(runGeneratorAgent).mockResolvedValue(cannedResult('generator', 0.05));
    vi.mocked(runEvaluatorAgent).mockImplementation(async (opts) => {
      evalCallCount++;
      // Write PASS on the second call
      const verdict = evalCallCount >= 2 ? 'PASS' : 'FAIL';
      await writeFile(opts.evalReportPath, `## Verdict\n${verdict}`);
      return cannedResult('evaluator', 0.03);
    });

    const result = await build({
      projectDir,
      handoffDir: hDir,
      maxCycles: 5,
      useWorktree: false,
    });

    expect(result.success).toBe(true);
    expect(result.totalCycles).toBe(2);
    expect(result.cycles[0].verdict).toBe('FAIL');
    expect(result.cycles[1].verdict).toBe('PASS');
  });

  it('respects maxCycles when all cycles fail', async () => {
    const hDir = handoffDir();
    await mockWriteHandoffFiles(hDir, 'FAIL');

    vi.mocked(runGeneratorAgent).mockResolvedValue(cannedResult('generator', 0.05));
    vi.mocked(runEvaluatorAgent).mockImplementation(async (opts) => {
      await writeFile(opts.evalReportPath, '## Verdict\nFAIL');
      return cannedResult('evaluator', 0.03);
    });

    const result = await build({
      projectDir,
      handoffDir: hDir,
      maxCycles: 3,
      useWorktree: false,
    });

    expect(result.success).toBe(false);
    expect(result.verdict).toBe('FAIL');
    expect(result.totalCycles).toBe(3);
    expect(vi.mocked(runGeneratorAgent)).toHaveBeenCalledTimes(3);
    expect(vi.mocked(runEvaluatorAgent)).toHaveBeenCalledTimes(3);
  });

  it('aggregates cost and tokens correctly', async () => {
    const hDir = handoffDir();
    await mockWriteHandoffFiles(hDir, 'PASS');

    vi.mocked(runGeneratorAgent).mockResolvedValue(cannedResult('generator', 0.05));
    vi.mocked(runEvaluatorAgent).mockResolvedValue(cannedResult('evaluator', 0.03));

    const result = await build({
      projectDir,
      handoffDir: hDir,
      maxCycles: 1,
      useWorktree: false,
    });

    expect(result.totalCostUSD).toBeCloseTo(0.08);
    // Each canned result has 100 input + 50 output = 150 tokens
    // 1 cycle = generator (150) + evaluator (150) = 300
    expect(result.totalTokens).toBe(300);
  });

  it('appends run log entries for each phase', async () => {
    const hDir = handoffDir();
    await mockWriteHandoffFiles(hDir, 'PASS');

    vi.mocked(runGeneratorAgent).mockResolvedValue(cannedResult('generator', 0.05));
    vi.mocked(runEvaluatorAgent).mockResolvedValue(cannedResult('evaluator', 0.03));

    await build({
      projectDir,
      handoffDir: hDir,
      maxCycles: 1,
      useWorktree: false,
    });

    const runLog = await readFile(join(hDir, 'run-log.md'), 'utf-8');
    const dataRows = runLog.split('\n').filter((l) => l.match(/^\| \d{4}/));
    // 1 cycle = 1 generate row + 1 evaluate row
    expect(dataRows).toHaveLength(2);
    expect(dataRows[0]).toContain('generate');
    expect(dataRows[1]).toContain('evaluate');
  });
});

describe('run()', () => {
  it('auto-inits when no config exists, then plans and builds', async () => {
    // Remove the config file so auto-init triggers
    const { rm: rmFile } = await import('node:fs/promises');
    await rmFile(configPath);

    // Init agent should write the config file
    vi.mocked(runInitAgent).mockImplementation(async (opts) => {
      await mkdir(join(projectDir, DEFAULTS.HARNESS_DIR), { recursive: true });
      await writeFile(opts.outputConfigPath, '# Auto-generated config');
      return cannedResult('init', 0.01);
    });

    // Planner writes handoff files
    vi.mocked(runPlannerAgent).mockImplementation(async (opts) => {
      await mockWriteHandoffFiles(opts.handoffDir, 'PASS');
      return cannedResult('planner', 0.02);
    });

    vi.mocked(runGeneratorAgent).mockResolvedValue(cannedResult('generator', 0.05));
    vi.mocked(runEvaluatorAgent).mockResolvedValue(cannedResult('evaluator', 0.03));

    const result = await run({ projectDir, maxCycles: 1, useWorktree: false });

    expect(vi.mocked(runInitAgent)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runPlannerAgent)).toHaveBeenCalledTimes(1);
    expect(result.plan.featureName).toBe('2026-03-28_120000-bold-calm-falcon');
    expect(result.build.success).toBe(true);
  });
});
