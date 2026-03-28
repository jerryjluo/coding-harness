#!/usr/bin/env node

import 'dotenv/config';
import { Command } from 'commander';
import { resolve } from 'node:path';
import { init, plan, build, run } from './orchestrator.js';

const program = new Command();

program
  .name('harness')
  .description('Autonomous coding agent harness with generator-evaluator architecture')
  .version('0.1.0');

// ─── harness init <path> ─────────────────────────────────────

program
  .command('init')
  .description('Explore a project and generate its config')
  .argument('<path>', 'Path to the project to explore')
  .option('-o, --output <path>', 'Output path for the config JSON')
  .action(async (projectPath: string, opts: { output?: string }) => {
    try {
      const configPath = await init({
        projectPath: resolve(projectPath),
        outputPath: opts.output ? resolve(opts.output) : undefined,
      });
      console.log(`\nConfig written to: ${configPath}`);
    } catch (err) {
      console.error('Init failed:', err);
      process.exit(1);
    }
  });

// ─── harness plan ────────────────────────────────────────────

program
  .command('plan')
  .description('Interactive planning session to produce feature contract, design doc, and behavioral spec')
  .option('-p, --project <config>', 'Path to project config JSON')
  .option('--new <name>', 'Greenfield mode: create a new project with this name')
  .option('--contract <path>', 'Resume from an existing contract')
  .option('-f, --feature <description>', 'Feature description (skips interactive phase)')
  .action(async (opts: { project?: string; new?: string; contract?: string; feature?: string }) => {
    try {
      const result = await plan({
        projectConfig: opts.project ? resolve(opts.project) : undefined,
        newProject: opts.new ?? undefined,
        existingContract: opts.contract ? resolve(opts.contract) : undefined,
        featureDescription: opts.feature ?? undefined,
      });
      console.log(`\nFeature: ${result.featureName}`);
      console.log('Planning artifacts:');
      console.log(`  Contract:       ${result.contractPath}`);
      console.log(`  Design doc:     ${result.designDocPath}`);
      console.log(`  Behavioral spec: ${result.behavioralSpecPath}`);
      if (result.projectConfigPath) {
        console.log(`  Project config:  ${result.projectConfigPath}`);
      }
      console.log(`  Cost: $${result.costUSD.toFixed(4)}`);
    } catch (err) {
      console.error('Planning failed:', err);
      process.exit(1);
    }
  });

// ─── harness build ───────────────────────────────────────────

program
  .command('build')
  .description('Autonomous build loop: generate code and evaluate until PASS or max retries')
  .requiredOption('-p, --project <config>', 'Path to project config JSON')
  .requiredOption('-d, --handoff-dir <path>', 'Path to handoff directory containing planning artifacts')
  .option('-m, --max-cycles <n>', 'Maximum generate-evaluate cycles', '5')
  .option('--no-worktree', 'Work in-place on current branch instead of creating a worktree')
  .action(async (opts: {
    project: string;
    handoffDir: string;
    maxCycles: string;
    worktree: boolean;
  }) => {
    try {
      const result = await build({
        projectConfig: resolve(opts.project),
        handoffDir: resolve(opts.handoffDir),
        maxCycles: parseInt(opts.maxCycles, 10),
        useWorktree: opts.worktree,
      });

      if (result.success) {
        console.log(`\nSUCCESS — Branch: ${result.branchName}`);
        if (result.useWorktree) {
          console.log(`Worktree: ${result.workDir}`);
        }
      } else {
        console.log(`\nFAIL after ${result.totalCycles} cycles`);
      }

      console.log(`Total cost: $${result.totalCostUSD.toFixed(4)}`);
      console.log(`Total duration: ${(result.totalDurationMs / 1000 / 60).toFixed(1)} minutes`);

      process.exit(result.success ? 0 : 1);
    } catch (err) {
      console.error('Build failed:', err);
      process.exit(1);
    }
  });

// ─── harness run ─────────────────────────────────────────────

program
  .command('run')
  .description('Plan interactively, then build autonomously (convenience combo)')
  .option('-p, --project <config>', 'Path to project config JSON')
  .option('--new <name>', 'Greenfield mode: create a new project with this name')
  .option('-f, --feature <description>', 'Feature description (skips interactive phase)')
  .option('-m, --max-cycles <n>', 'Maximum generate-evaluate cycles', '5')
  .option('--no-worktree', 'Work in-place on current branch instead of creating a worktree')
  .action(async (opts: {
    project?: string;
    new?: string;
    feature?: string;
    maxCycles: string;
    worktree: boolean;
  }) => {
    try {
      const result = await run({
        projectConfig: opts.project ? resolve(opts.project) : undefined,
        newProject: opts.new ?? undefined,
        featureDescription: opts.feature ?? undefined,
        maxCycles: parseInt(opts.maxCycles, 10),
        useWorktree: opts.worktree,
      });

      if (result.build.success) {
        console.log(`\nSUCCESS — Branch: ${result.build.branchName}`);
        if (result.build.useWorktree) {
          console.log(`Worktree: ${result.build.workDir}`);
        }
      } else {
        console.log(`\nFAIL after ${result.build.totalCycles} cycles`);
      }

      console.log(`Plan cost: $${result.plan.costUSD.toFixed(4)}`);
      console.log(`Build cost: $${result.build.totalCostUSD.toFixed(4)}`);
      console.log(`Total: $${(result.plan.costUSD + result.build.totalCostUSD).toFixed(4)}`);

      process.exit(result.build.success ? 0 : 1);
    } catch (err) {
      console.error('Run failed:', err);
      process.exit(1);
    }
  });

program.parse();
