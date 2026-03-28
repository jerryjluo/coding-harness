import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { WorktreeManager } from './worktree.js';
import { HandoffManager } from './handoff.js';
import { runInitAgent } from './agents/init.js';
import { runPlannerAgent } from './agents/planner.js';
import { runGeneratorAgent } from './agents/generator.js';
import { runEvaluatorAgent } from './agents/evaluator.js';
import type {
  ProjectConfig,
  PlanOptions,
  BuildOptions,
  InitOptions,
  PlanResult,
  BuildResult,
  RunResult,
  CycleResult,
} from './types.js';
import { DEFAULTS } from './types.js';

function log(msg: string) {
  const timestamp = new Date().toISOString().slice(11, 19);
  console.log(`[${timestamp}] ${msg}`);
}

function logPhase(phase: string) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ${phase}`);
  console.log(`${'='.repeat(60)}\n`);
}

// ─── Phase 0: Init ───────────────────────────────────────────

export async function init(options: InitOptions): Promise<string> {
  logPhase('Phase 0: Init — Exploring project and generating config');

  const projectPath = resolve(options.projectPath);
  const projectName = projectPath.split('/').pop() ?? 'project';
  const outputPath = options.outputPath ?? join(process.cwd(), DEFAULTS.PROJECTS_DIR, `${projectName}.json`);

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

export async function plan(options: PlanOptions): Promise<PlanResult> {
  const isGreenfield = !!options.newProject;

  logPhase(isGreenfield
    ? `Phase 1: Plan — New project "${options.newProject}"`
    : 'Phase 1: Plan — Interactive planning session');

  let projectConfig: ProjectConfig | null = null;
  let cwd = process.cwd();

  if (options.projectConfig) {
    const configContent = await readFile(options.projectConfig, 'utf-8');
    projectConfig = JSON.parse(configContent) as ProjectConfig;
    cwd = projectConfig.repoPath;
    log(`Project: ${projectConfig.name}`);
    log(`Repo: ${projectConfig.repoPath}`);
  }

  // Create a temporary handoff directory for planning artifacts
  const handoffDir = join(cwd, DEFAULTS.HANDOFF_DIR);

  const result = await runPlannerAgent({
    projectConfigPath: options.projectConfig ?? undefined,
    isGreenfield,
    projectName: options.newProject ?? undefined,
    handoffDir,
    cwd,
    featureDescription: options.featureDescription ?? undefined,
  });

  log(`Planning complete — cost: $${result.usage.costUSD.toFixed(4)}`);

  const planResult: PlanResult = {
    contractPath: join(handoffDir, 'feature-contract.md'),
    designDocPath: join(handoffDir, 'design-doc.md'),
    behavioralSpecPath: join(handoffDir, 'behavioral-spec.md'),
    costUSD: result.usage.costUSD,
  };

  if (isGreenfield) {
    planResult.projectConfigPath = join(
      process.cwd(),
      DEFAULTS.PROJECTS_DIR,
      `${options.newProject}.json`,
    );
  }

  return planResult;
}

// ─── Phase 2: Build ──────────────────────────────────────────

export async function build(options: BuildOptions): Promise<BuildResult> {
  logPhase('Phase 2: Build — Autonomous generate-evaluate loop');

  const maxCycles = options.maxCycles ?? DEFAULTS.MAX_CYCLES;
  const configContent = await readFile(options.projectConfig, 'utf-8');
  const projectConfig = JSON.parse(configContent) as ProjectConfig;

  log(`Project: ${projectConfig.name}`);
  log(`Max cycles: ${maxCycles}`);

  // Read planning artifacts from the source handoff directory
  const sourceHandoff = new HandoffManager(options.handoffDir);
  const sourcePaths = sourceHandoff.getPaths();

  // Create worktree
  const worktreeManager = new WorktreeManager();
  const featureName = extractFeatureName(sourcePaths.featureContract);
  const worktree = await worktreeManager.create(
    projectConfig.repoPath,
    featureName,
    projectConfig.baseBranch,
  );

  log(`Worktree created: ${worktree.path}`);
  log(`Branch: ${worktree.branch}`);

  // Set up handoff manager in worktree and copy planning artifacts
  const handoff = new HandoffManager(worktree.handoffDir);
  await handoff.ensureDir();

  const contract = await readFile(sourcePaths.featureContract, 'utf-8');
  await handoff.writeFeatureContract(contract);

  if (existsSync(sourcePaths.designDoc)) {
    const designDoc = await readFile(sourcePaths.designDoc, 'utf-8');
    await handoff.writeDesignDoc(designDoc);
  }

  const behavioralSpec = await readFile(sourcePaths.behavioralSpec, 'utf-8');
  await handoff.writeBehavioralSpec(behavioralSpec);

  const startTime = Date.now();
  const cycles: CycleResult[] = [];
  let finalVerdict: 'PASS' | 'FAIL' = 'FAIL';

  const paths = handoff.getPaths();

  for (let cycle = 1; cycle <= maxCycles; cycle++) {
    logPhase(`Cycle ${cycle}/${maxCycles}`);
    const cycleStart = Date.now();
    let cycleCost = 0;
    let cycleTokens = 0;

    // ─── Generate ────────────────────────────────────
    log(`[Cycle ${cycle}] Starting generator (${DEFAULTS.GENERATOR_MODEL})...`);

    const genResult = await runGeneratorAgent({
      projectConfigPath: options.projectConfig,
      contractPath: paths.featureContract,
      designDocPath: paths.designDoc,
      evalReportPath: cycle > 1 ? paths.evalReport : null,
      worktreePath: worktree.path,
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
      projectConfigPath: options.projectConfig,
      contractPath: paths.featureContract,
      behavioralSpecPath: paths.behavioralSpec,
      selfEvalPath: paths.selfEval,
      worktreePath: worktree.path,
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

  // Clean up on failure, preserve on success
  if (finalVerdict === 'FAIL') {
    log('All cycles exhausted — FAIL. Cleaning up worktree...');
    await worktreeManager.cleanup(worktree);
  } else {
    log(`SUCCESS — Branch ready for review: ${worktree.branch}`);
    log(`Worktree preserved at: ${worktree.path}`);
  }

  logPhase('Build Summary');
  log(`Verdict: ${finalVerdict}`);
  log(`Cycles: ${cycles.length}/${maxCycles}`);
  log(`Total cost: $${totalCost.toFixed(4)}`);
  log(`Total tokens: ${totalTokens.toLocaleString()}`);
  log(`Total duration: ${(totalDuration / 1000 / 60).toFixed(1)} minutes`);
  if (finalVerdict === 'PASS') {
    log(`Branch: ${worktree.branch}`);
  }

  return {
    success: finalVerdict === 'PASS',
    verdict: finalVerdict,
    totalCycles: cycles.length,
    worktreePath: worktree.path,
    branchName: worktree.branch,
    cycles,
    totalCostUSD: totalCost,
    totalTokens,
    totalDurationMs: totalDuration,
  };
}

// ─── Convenience: Plan + Build ───────────────────────────────

export async function run(options: PlanOptions & { maxCycles?: number }): Promise<RunResult> {
  const planResult = await plan(options);

  // Determine the project config to use for build
  const projectConfig = options.projectConfig ?? planResult.projectConfigPath;
  if (!projectConfig) {
    throw new Error('No project config available. Provide --project or use greenfield mode.');
  }

  // The plan result paths are all under the same handoff dir
  const handoffDir = planResult.contractPath.replace(/\/[^/]+$/, '');

  const buildResult = await build({
    projectConfig,
    handoffDir,
    maxCycles: options.maxCycles,
  });

  return { plan: planResult, build: buildResult };
}

// ─── Helpers ─────────────────────────────────────────────────

function extractFeatureName(contractPath: string): string {
  // Try to extract a meaningful name from the contract file path or content
  const fileName = contractPath.split('/').pop() ?? 'feature';
  return fileName.replace(/\.md$/, '').replace(/feature-contract/, 'feature');
}
