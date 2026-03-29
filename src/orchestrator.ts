/**
 * Orchestrator — coordinates the four-phase harness pipeline.
 *
 * The harness runs features through a multi-agent pipeline:
 *
 * 1. **Init** — Explores the target project and generates a `project.md` config file.
 * 2. **Plan** — Creates a feature contract, design doc, and behavioral spec.
 * 3. **Build** — Runs a generate-evaluate loop (up to N cycles) until the implementation passes.
 * 4. **Run** — Convenience wrapper that chains init (if needed) -> plan -> build.
 *
 * Each phase delegates to a specialized Claude Code agent via the SDK and communicates
 * through markdown files in the handoff directory (`.harness/<feature-name>/`).
 */

import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { exec as execCb } from 'node:child_process';
import { promisify } from 'node:util';
import { WorktreeManager } from './worktree.js';
import { HandoffManager } from './handoff.js';
import { generateFeatureName } from './names.js';
import { runInitAgent } from './agents/init.js';
import { runPlannerAgent } from './agents/planner.js';
import { runGeneratorAgent } from './agents/generator.js';
import { runEvaluatorAgent } from './agents/evaluator.js';
import type {
  PlanOptions,
  BuildOptions,
  InitOptions,
  PlanResult,
  BuildResult,
  RunResult,
  CycleResult,
} from './types.js';
import { DEFAULTS, projectConfigPath } from './types.js';

/** Prints a timestamped log line to stdout. */
function log(msg: string) {
  const timestamp = new Date().toISOString().slice(11, 19);
  console.log(`[${timestamp}] ${msg}`);
}

const exec = promisify(execCb);

/**
 * Detects the default branch of a git repository.
 *
 * Tries `origin/HEAD` first, then falls back to checking for `main` or `master`.
 */
async function detectBaseBranch(repoPath: string): Promise<string> {
  try {
    const { stdout } = await exec('git symbolic-ref refs/remotes/origin/HEAD', { cwd: repoPath });
    return stdout.trim().replace('refs/remotes/origin/', '');
  } catch {
    // Fallback: check if main or master exists
    try {
      await exec('git rev-parse --verify main', { cwd: repoPath });
      return 'main';
    } catch {
      return 'master';
    }
  }
}

/** Prints a prominent phase banner to stdout. */
function logPhase(phase: string) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ${phase}`);
  console.log(`${'='.repeat(60)}\n`);
}

// ─── Phase 0: Init ───────────────────────────────────────────

/**
 * Runs the init agent to explore a project and generate a `project.md` config file.
 *
 * @returns The absolute path to the written config file.
 * @throws If the init agent fails to write the config file.
 */
export async function init(options: InitOptions): Promise<string> {
  logPhase('Phase 0: Init — Exploring project and generating config');

  const projectPath = resolve(options.projectPath);
  const outputPath = options.outputPath ?? projectConfigPath(projectPath);

  log(`Exploring project at: ${projectPath}`);
  log(`Config will be written to: ${outputPath}`);

  const result = await runInitAgent({
    projectPath,
    outputConfigPath: outputPath,
  });

  log(`Init complete — cost: $${result.usage.costUSD.toFixed(4)}, tokens: ${result.usage.inputTokens + result.usage.outputTokens}`);

  if (!existsSync(outputPath)) {
    throw new Error(`Init agent did not write config file to ${outputPath}. Check agent output for errors.`);
  }

  return outputPath;
}

// ─── Phase 1: Plan ───────────────────────────────────────────

/**
 * Runs the planner agent to produce planning artifacts for a new feature.
 *
 * Creates a unique feature directory under `.harness/` and generates:
 * - `feature-contract.md` — Requirements and acceptance criteria
 * - `design-doc.md` — Architecture and component design
 * - `behavioral-spec.md` — Testable Given/When/Then scenarios
 *
 * @throws If `projectDir` is not provided.
 */
export async function plan(options: PlanOptions): Promise<PlanResult> {
  logPhase('Phase 1: Plan');

  if (!options.projectDir) {
    throw new Error('No project directory provided. Use -p to specify the project path.');
  }

  const projectDir = resolve(options.projectDir);
  const configFilePath = projectConfigPath(projectDir);
  const projectName = projectDir.split('/').pop() ?? 'unknown';

  log(`Project: ${projectName}`);
  log(`Repo: ${projectDir}`);

  // Generate a unique feature name and create the .harness/<name>/ directory
  const featureName = generateFeatureName();
  const featureDir = join(projectDir, DEFAULTS.HARNESS_DIR, featureName);

  log(`Feature name: ${featureName}`);
  log(`Artifacts dir: ${featureDir}`);

  const result = await runPlannerAgent({
    projectConfigPath: configFilePath,
    handoffDir: featureDir,
    cwd: projectDir,
    featureDescription: options.featureDescription ?? undefined,
  });

  log(`Planning complete — cost: $${result.usage.costUSD.toFixed(4)}`);

  return {
    featureName,
    contractPath: join(featureDir, 'feature-contract.md'),
    designDocPath: join(featureDir, 'design-doc.md'),
    behavioralSpecPath: join(featureDir, 'behavioral-spec.md'),
    costUSD: result.usage.costUSD,
  };
}

// ─── Phase 2: Build ──────────────────────────────────────────

/**
 * Runs the autonomous generate-evaluate loop to implement a feature.
 *
 * For each cycle:
 * 1. The **generator** agent reads the contract and design doc (or previous eval report
 *    on retry), implements the feature, and writes a self-evaluation.
 * 2. The **evaluator** agent independently verifies the implementation against the
 *    behavioral spec and produces a PASS/FAIL verdict.
 *
 * The loop exits early on PASS or after `maxCycles` FAILs. On PASS with worktree mode,
 * the worktree and branch are preserved for review. On FAIL, the worktree is cleaned up.
 */
export async function build(options: BuildOptions): Promise<BuildResult> {
  logPhase('Phase 2: Build — Autonomous generate-evaluate loop');

  const maxCycles = options.maxCycles ?? DEFAULTS.MAX_CYCLES;
  const projectDir = resolve(options.projectDir);
  const configFilePath = projectConfigPath(projectDir);
  const projectName = projectDir.split('/').pop() ?? 'unknown';
  const baseBranch = await detectBaseBranch(projectDir);

  const useWorktree = options.useWorktree !== false;

  log(`Project: ${projectName}`);
  log(`Max cycles: ${maxCycles}`);
  log(`Mode: ${useWorktree ? 'worktree (isolated branch)' : 'in-place (current branch)'}`);

  // The feature dir (.harness/<name>/) holds both planning artifacts and the worktree
  const handoff = new HandoffManager(options.handoffDir);
  const paths = handoff.getPaths();

  let worktreeManager: WorktreeManager | null = null;
  let worktree: import('./types.js').WorktreeInfo | null = null;
  let workDir: string;
  let branchName: string;

  if (useWorktree) {
    // Create worktree inside the feature directory
    worktreeManager = new WorktreeManager();
    worktree = await worktreeManager.create(
      projectDir,
      options.handoffDir,
      baseBranch,
    );
    workDir = worktree.path;
    branchName = worktree.branch;

    log(`Worktree created: ${workDir}`);
    log(`Branch: ${branchName}`);
  } else {
    // Work directly in the project repo on whatever branch is checked out
    workDir = projectDir;
    const { stdout } = await exec('git rev-parse --abbrev-ref HEAD', { cwd: workDir });
    branchName = stdout.trim();

    log(`Working in-place: ${workDir}`);
    log(`Current branch: ${branchName}`);
  }

  const startTime = Date.now();
  const cycles: CycleResult[] = [];
  let finalVerdict: 'PASS' | 'FAIL' = 'FAIL';

  for (let cycle = 1; cycle <= maxCycles; cycle++) {
    logPhase(`Cycle ${cycle}/${maxCycles}`);
    const cycleStart = Date.now();
    let cycleCost = 0;
    let cycleTokens = 0;

    // ─── Generate ────────────────────────────────────
    log(`[Cycle ${cycle}] Starting generator (${DEFAULTS.GENERATOR_MODEL})...`);

    const genResult = await runGeneratorAgent({
      projectConfigPath: configFilePath,
      contractPath: paths.featureContract,
      designDocPath: paths.designDoc,
      evalReportPath: cycle > 1 ? paths.evalReport : null,
      selfEvalPath: paths.selfEval,
      worktreePath: workDir,
      isRetry: cycle > 1,
      cycle,
    });

    cycleCost += genResult.usage.costUSD;
    cycleTokens += genResult.usage.inputTokens + genResult.usage.outputTokens;

    log(`[Cycle ${cycle}] Generator done — cost: $${genResult.usage.costUSD.toFixed(4)}, duration: ${(genResult.usage.durationMs / 1000).toFixed(1)}s`);

    await handoff.appendRunLog({
      timestamp: new Date().toISOString(),
      cycle,
      phase: 'generate',
      agent: 'generator',
      model: DEFAULTS.GENERATOR_MODEL,
      tokens: genResult.usage.inputTokens + genResult.usage.outputTokens,
      costUSD: genResult.usage.costUSD,
      durationMs: genResult.usage.durationMs,
    });

    // ─── Evaluate ────────────────────────────────────
    log(`[Cycle ${cycle}] Starting evaluator (${DEFAULTS.EVALUATOR_MODEL})...`);

    const evalResult = await runEvaluatorAgent({
      projectConfigPath: configFilePath,
      contractPath: paths.featureContract,
      behavioralSpecPath: paths.behavioralSpec,
      selfEvalPath: paths.selfEval,
      worktreePath: workDir,
      evalReportPath: paths.evalReport,
    });

    cycleCost += evalResult.usage.costUSD;
    cycleTokens += evalResult.usage.inputTokens + evalResult.usage.outputTokens;

    log(`[Cycle ${cycle}] Evaluator done — cost: $${evalResult.usage.costUSD.toFixed(4)}, duration: ${(evalResult.usage.durationMs / 1000).toFixed(1)}s`);

    // Parse verdict
    let verdict: 'PASS' | 'FAIL' = 'FAIL';
    try {
      const evalReport = await handoff.readEvalReport();
      verdict = handoff.parseVerdict(evalReport);
    } catch {
      log(`[Cycle ${cycle}] Warning: could not read eval report, defaulting to FAIL`);
    }

    await handoff.appendRunLog({
      timestamp: new Date().toISOString(),
      cycle,
      phase: 'evaluate',
      agent: 'evaluator',
      model: DEFAULTS.EVALUATOR_MODEL,
      verdict,
      tokens: evalResult.usage.inputTokens + evalResult.usage.outputTokens,
      costUSD: evalResult.usage.costUSD,
      durationMs: evalResult.usage.durationMs,
    });

    const cycleDuration = Date.now() - cycleStart;
    cycles.push({
      cycle,
      verdict,
      evalReportPath: paths.evalReport,
      costUSD: cycleCost,
      tokensUsed: cycleTokens,
      durationMs: cycleDuration,
    });

    log(`[Cycle ${cycle}] Verdict: ${verdict} (cost: $${cycleCost.toFixed(4)}, duration: ${(cycleDuration / 1000).toFixed(1)}s)`);

    if (verdict === 'PASS') {
      finalVerdict = 'PASS';
      break;
    }

    if (cycle < maxCycles) {
      log(`[Cycle ${cycle}] FAIL — retrying (${maxCycles - cycle} attempts remaining)`);
    }
  }

  const totalDuration = Date.now() - startTime;
  const totalCost = cycles.reduce((sum, c) => sum + c.costUSD, 0);
  const totalTokens = cycles.reduce((sum, c) => sum + c.tokensUsed, 0);

  // Commit any uncommitted changes left by the generator agent
  if (finalVerdict === 'PASS') {
    try {
      const { stdout: statusOut } = await exec('git status --porcelain', { cwd: workDir });
      if (statusOut.trim()) {
        log('Committing uncommitted changes left by generator agent...');
        await exec('git add -A', { cwd: workDir });
        await exec('git commit -m "chore: commit remaining changes from harness run"', { cwd: workDir });
        log('Committed remaining changes.');
      }
    } catch (err) {
      log(`Warning: failed to commit remaining changes: ${(err as Error).message}`);
    }
  }

  // Clean up on failure, preserve on success
  if (useWorktree && worktreeManager && worktree) {
    if (finalVerdict === 'FAIL') {
      log('All cycles exhausted — FAIL. Cleaning up worktree...');
      await worktreeManager.cleanup(worktree);
    } else {
      log(`SUCCESS — Branch ready for review: ${branchName}`);
      log(`Worktree preserved at: ${workDir}`);
    }
  } else {
    if (finalVerdict === 'FAIL') {
      log('All cycles exhausted — FAIL.');
    } else {
      log(`SUCCESS — Changes on branch: ${branchName}`);
    }
  }

  logPhase('Build Summary');
  log(`Verdict: ${finalVerdict}`);
  log(`Cycles: ${cycles.length}/${maxCycles}`);
  log(`Total cost: $${totalCost.toFixed(4)}`);
  log(`Total tokens: ${totalTokens.toLocaleString()}`);
  log(`Total duration: ${(totalDuration / 1000 / 60).toFixed(1)} minutes`);
  if (finalVerdict === 'PASS') {
    log(`Branch: ${branchName}`);
  }

  return {
    success: finalVerdict === 'PASS',
    verdict: finalVerdict,
    totalCycles: cycles.length,
    workDir,
    branchName,
    useWorktree,
    cycles,
    totalCostUSD: totalCost,
    totalTokens,
    totalDurationMs: totalDuration,
  };
}

// ─── Convenience: Plan + Build ───────────────────────────────

/**
 * Runs the full pipeline: init (if config missing) -> plan -> build.
 *
 * This is the main entry point for one-command feature development.
 * If the project doesn't have a `.harness/project.md` config, the init agent
 * runs automatically before planning begins.
 */
export async function run(options: PlanOptions & { maxCycles?: number; useWorktree?: boolean }): Promise<RunResult> {
  // Auto-init: if a project dir is given but has no config, run init first
  if (options.projectDir) {
    const configFile = projectConfigPath(resolve(options.projectDir));
    if (!existsSync(configFile)) {
      log(`No config found at ${configFile} — running init automatically...`);
      await init({ projectPath: options.projectDir });
    }
  }

  const planResult = await plan(options);

  // The plan result paths are all under the same handoff dir
  const handoffDir = planResult.contractPath.replace(/\/[^/]+$/, '');

  const buildResult = await build({
    projectDir: options.projectDir!,
    handoffDir,
    maxCycles: options.maxCycles,
    useWorktree: options.useWorktree,
  });

  return { plan: planResult, build: buildResult };
}

