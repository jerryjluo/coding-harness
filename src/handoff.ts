/**
 * Manages the handoff directory that sits between agents in the harness pipeline.
 *
 * Each feature gets a handoff directory (e.g. `.harness/<feature-name>/`) containing
 * markdown artifacts that agents read from and write to:
 *
 * - **feature-contract.md** — Requirements and acceptance criteria (planner -> generator)
 * - **design-doc.md** — Architecture and component design (planner -> generator)
 * - **behavioral-spec.md** — Testable scenarios in Given/When/Then format (planner -> evaluator)
 * - **self-eval.md** — Generator's self-assessment (generator -> evaluator)
 * - **eval-report.md** — Evaluator's verdict and findings (evaluator -> generator on retry)
 * - **run-log.md** — Append-only markdown table tracking every agent invocation
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { EvalVerdict, RunLogEntry } from './types.js';

/** Maps logical artifact names to their filenames on disk. */
const FILES = {
  featureContract: 'feature-contract.md',
  designDoc: 'design-doc.md',
  behavioralSpec: 'behavioral-spec.md',
  selfEval: 'self-eval.md',
  evalReport: 'eval-report.md',
  runLog: 'run-log.md',
} as const;

const RUN_LOG_HEADER = [
  '# Run Log',
  '',
  '| Timestamp | Cycle | Phase | Agent | Model | Verdict | Tokens | Cost (USD) | Duration (ms) |',
  '|-----------|-------|-------|-------|-------|---------|--------|------------|---------------|',
].join('\n');

/**
 * Reads and writes handoff artifacts within a single feature's directory.
 *
 * Each instance is bound to one handoff directory and provides typed
 * read/write methods for every artifact, plus a run-log appender and
 * verdict parser for evaluation reports.
 */
export class HandoffManager {
  private handoffDir: string;

  constructor(handoffDir: string) {
    this.handoffDir = handoffDir;
  }

  // -- Helpers ----------------------------------------------------------------

  /** Creates the handoff directory (and parents) if it doesn't already exist. */
  async ensureDir(): Promise<void> {
    await mkdir(this.handoffDir, { recursive: true });
  }

  /** Resolves the absolute path for a given artifact file. */
  private filePath(name: keyof typeof FILES): string {
    return join(this.handoffDir, FILES[name]);
  }

  /** Writes content to an artifact file, creating the directory if needed. Returns the file path. */
  private async writeHandoff(name: keyof typeof FILES, content: string): Promise<string> {
    await this.ensureDir();
    const path = this.filePath(name);
    await writeFile(path, content, 'utf-8');
    return path;
  }

  /** Reads the full content of an artifact file. Throws if the file doesn't exist. */
  private async readHandoff(name: keyof typeof FILES): Promise<string> {
    return readFile(this.filePath(name), 'utf-8');
  }

  // -- Write methods ----------------------------------------------------------

  async writeFeatureContract(content: string): Promise<string> {
    return this.writeHandoff('featureContract', content);
  }

  async writeDesignDoc(content: string): Promise<string> {
    return this.writeHandoff('designDoc', content);
  }

  async writeBehavioralSpec(content: string): Promise<string> {
    return this.writeHandoff('behavioralSpec', content);
  }

  async writeSelfEval(content: string): Promise<string> {
    return this.writeHandoff('selfEval', content);
  }

  async writeEvalReport(content: string): Promise<string> {
    return this.writeHandoff('evalReport', content);
  }

  /** Appends a row to the run log table. Creates the file with headers if it doesn't exist. */
  async appendRunLog(entry: RunLogEntry): Promise<void> {
    await this.ensureDir();
    const path = this.filePath('runLog');

    let existing: string;
    try {
      existing = await readFile(path, 'utf-8');
    } catch {
      // File doesn't exist yet — seed it with the table header.
      existing = RUN_LOG_HEADER + '\n';
    }

    const verdict = entry.verdict ?? '-';
    const row = `| ${entry.timestamp} | ${entry.cycle} | ${entry.phase} | ${entry.agent} | ${entry.model} | ${verdict} | ${entry.tokens} | $${entry.costUSD.toFixed(4)} | ${entry.durationMs} |`;

    await writeFile(path, existing + row + '\n', 'utf-8');
  }

  // -- Read methods -----------------------------------------------------------

  async readFeatureContract(): Promise<string> {
    return this.readHandoff('featureContract');
  }

  async readDesignDoc(): Promise<string> {
    return this.readHandoff('designDoc');
  }

  async readBehavioralSpec(): Promise<string> {
    return this.readHandoff('behavioralSpec');
  }

  async readSelfEval(): Promise<string> {
    return this.readHandoff('selfEval');
  }

  async readEvalReport(): Promise<string> {
    return this.readHandoff('evalReport');
  }

  async readRunLog(): Promise<string> {
    return this.readHandoff('runLog');
  }

  // -- Verdict parsing --------------------------------------------------------

  /**
   * Extracts a PASS/FAIL verdict from an evaluation report.
   *
   * Search order:
   * 1. Looks for a `## Verdict` heading and checks the next 3 lines for PASS/FAIL.
   * 2. Falls back to scanning the first 5 lines of the report.
   * 3. Defaults to FAIL if no keyword is found.
   */
  parseVerdict(evalReport: string): EvalVerdict {
    const lines = evalReport.split('\n');

    // First, look for a "## Verdict" section and check the line(s) after it.
    const verdictIdx = lines.findIndex((l) => /^##\s+verdict/i.test(l.trim()));
    if (verdictIdx !== -1) {
      // Scan up to 3 lines after the heading for PASS/FAIL.
      const sectionLines = lines.slice(verdictIdx, verdictIdx + 4);
      for (const line of sectionLines) {
        if (/\bPASS\b/i.test(line)) return 'PASS';
        if (/\bFAIL\b/i.test(line)) return 'FAIL';
      }
    }

    // Fall back: check the first 5 lines.
    for (const line of lines.slice(0, 5)) {
      if (/\bPASS\b/i.test(line)) return 'PASS';
      if (/\bFAIL\b/i.test(line)) return 'FAIL';
    }

    return 'FAIL';
  }

  // -- Path accessors ---------------------------------------------------------

  /** Returns absolute paths for all artifact files in this handoff directory. */
  getPaths(): {
    featureContract: string;
    designDoc: string;
    behavioralSpec: string;
    selfEval: string;
    evalReport: string;
    runLog: string;
  } {
    return {
      featureContract: this.filePath('featureContract'),
      designDoc: this.filePath('designDoc'),
      behavioralSpec: this.filePath('behavioralSpec'),
      selfEval: this.filePath('selfEval'),
      evalReport: this.filePath('evalReport'),
      runLog: this.filePath('runLog'),
    };
  }
}
