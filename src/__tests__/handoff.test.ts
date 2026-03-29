import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HandoffManager } from '../handoff.js';
import type { RunLogEntry } from '../types.js';

let dir: string;
let handoff: HandoffManager;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'harness-test-handoff-'));
  handoff = new HandoffManager(dir);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('HandoffManager', () => {
  describe('write/read round-trips', () => {
    it('feature contract', async () => {
      const content = '# Feature Contract\nBuild the thing.';
      await handoff.writeFeatureContract(content);
      expect(await handoff.readFeatureContract()).toBe(content);
    });

    it('design doc', async () => {
      const content = '# Design Doc\nArchitecture details.';
      await handoff.writeDesignDoc(content);
      expect(await handoff.readDesignDoc()).toBe(content);
    });

    it('behavioral spec', async () => {
      const content = '# Behavioral Spec\n- Given X, expect Y.';
      await handoff.writeBehavioralSpec(content);
      expect(await handoff.readBehavioralSpec()).toBe(content);
    });

    it('self eval', async () => {
      const content = '# Self Eval\nAll criteria met.';
      await handoff.writeSelfEval(content);
      expect(await handoff.readSelfEval()).toBe(content);
    });

    it('eval report', async () => {
      const content = '## Verdict\nPASS\n\nLooks good.';
      await handoff.writeEvalReport(content);
      expect(await handoff.readEvalReport()).toBe(content);
    });
  });

  describe('getPaths', () => {
    it('returns correct file paths', () => {
      const paths = handoff.getPaths();
      expect(paths.featureContract).toBe(join(dir, 'feature-contract.md'));
      expect(paths.designDoc).toBe(join(dir, 'design-doc.md'));
      expect(paths.behavioralSpec).toBe(join(dir, 'behavioral-spec.md'));
      expect(paths.selfEval).toBe(join(dir, 'self-eval.md'));
      expect(paths.evalReport).toBe(join(dir, 'eval-report.md'));
      expect(paths.runLog).toBe(join(dir, 'run-log.md'));
    });
  });

  describe('appendRunLog', () => {
    const entry: RunLogEntry = {
      timestamp: '2026-03-28T12:00:00.000Z',
      cycle: 1,
      phase: 'generate',
      agent: 'generator',
      model: 'claude-sonnet-4-6',
      tokens: 1500,
      costUSD: 0.05,
      durationMs: 3000,
    };

    it('creates header and first row on first call', async () => {
      await handoff.appendRunLog(entry);
      const content = await handoff.readRunLog();
      expect(content).toContain('# Run Log');
      expect(content).toContain('| Timestamp |');
      expect(content).toContain('| 2026-03-28T12:00:00.000Z | 1 | generate |');
    });

    it('appends multiple rows', async () => {
      await handoff.appendRunLog(entry);
      await handoff.appendRunLog({ ...entry, cycle: 2, phase: 'evaluate', verdict: 'PASS' });
      const content = await handoff.readRunLog();
      const dataRows = content.split('\n').filter((l) => l.startsWith('| 2026'));
      expect(dataRows).toHaveLength(2);
    });
  });

  describe('parseVerdict', () => {
    it('extracts PASS from ## Verdict section', () => {
      expect(handoff.parseVerdict('## Verdict\nPASS\n\nGreat work.')).toBe('PASS');
    });

    it('extracts FAIL from ## Verdict section', () => {
      expect(handoff.parseVerdict('## Verdict\nFAIL — issues found\n\nFix these.')).toBe('FAIL');
    });

    it('handles "## Verdict: PASS" inline format', () => {
      expect(handoff.parseVerdict('## Verdict: PASS\n\nAll good.')).toBe('PASS');
    });

    it('falls back to first 5 lines when no ## Verdict heading', () => {
      expect(handoff.parseVerdict('Evaluation Report\nPASS\nDetails follow.')).toBe('PASS');
    });

    it('defaults to FAIL when no keyword found', () => {
      expect(handoff.parseVerdict('Some unrelated text\nno verdict here')).toBe('FAIL');
    });
  });
});
