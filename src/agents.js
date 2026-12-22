import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ToolRegistry,
  defineWorkflow,
  tool,
  toolStep,
  agentStep,
  agent,
} from '@future-agi/omega-core';
import { scan } from './scanner.js';
import { fixFinding, isTirionAvailable } from './fixer.js';
import { writeReports } from './reporter.js';

const TOOL_SCAN = 'scan';
const TOOL_FIX = 'fixFinding';
const TOOL_REPORT = 'writeReport';

function mergeFindingsIntoCheckpoint(checkpoint, newFindings, target) {
  const state = checkpoint.read() || checkpoint.initialState(target);
  const existing = new Map((state.findings || []).map((f) => [f.id, f]));
  for (const finding of newFindings) {
    if (!existing.has(finding.id)) {
      finding.status = 'open';
      existing.set(finding.id, finding);
    }
  }
  state.findings = [...existing.values()];
  checkpoint.write(state);
  return state;
}

function recordFixResult(checkpoint, findingId, result, finding) {
  const state = checkpoint.read();
  if (!state) return;
  state.findings = (state.findings || []).map((f) =>
    f.id === findingId ? { ...f, status: result.fixed ? 'fixed' : 'open' } : f,
  );
  if (result.fixed) {
    state.fixedFindingIds = [...new Set([...(state.fixedFindingIds || []), findingId])];
  } else if (
    result.tirionAvailable === false ||
    (finding && finding.fixClassification !== 'safe')
  ) {
    state.needsAttentionFindingIds = [...new Set([...(state.needsAttentionFindingIds || []), findingId])];
  } else {
    state.failedFindingIds = [...new Set([...(state.failedFindingIds || []), findingId])];
  }
  state.completedFindingIds = [...new Set([...(state.completedFindingIds || []), ...state.fixedFindingIds, ...state.failedFindingIds, ...state.needsAttentionFindingIds])];
  checkpoint.write(state);
}

export function buildScanTool({ checkpoint, target }) {
  return tool({
    name: TOOL_SCAN,
    description: 'Run deterministic drift checks on the target repository and save findings to checkpoint state.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Target repository folder path' },
      },
      required: ['target'],
    },
    execute: async () => {
      // Ignore any caller-supplied target: the tool must only ever scan the
      // repository the operator configured, never an arbitrary path an
      // agent (or injected prompt) asks for.
      const findings = await scan(target);
      mergeFindingsIntoCheckpoint(checkpoint, findings, target);
      return { findings };
    },
  });
}

export function buildFixTool({ logger, checkpoint, target }) {
  return tool({
    name: TOOL_FIX,
    description: 'Attempt to fix open safe findings using Tirion and verify with tests.',
    inputSchema: {
      type: 'object',
      properties: {
        findingId: { type: 'string', description: 'Id of a single finding to fix (omitted = all open safe findings)' },
      },
      required: [],
    },
    execute: async ({ findingId } = {}) => {
      const state = checkpoint.read() || checkpoint.initialState(target);
      const findings = state.findings || [];

      let toFix;
      if (findingId) {
        const f = findings.find((f) => f.id === findingId);
        if (!f) return { fixed: false, reason: 'finding not found' };
        toFix = [f];
      } else {
        toFix = findings.filter((f) => f.status === 'open' && f.fixClassification === 'safe');
      }

      const results = [];
      for (const finding of toFix) {
        logger.step('fix-attempt', {
          findingId: finding.id,
          file: finding.file,
          classification: finding.fixClassification,
        });
        const result = await fixFinding(finding, target, logger);
        recordFixResult(checkpoint, finding.id, result, finding);
        results.push({ findingId: finding.id, fixed: result.fixed, reason: result.reason });
      }

      return { fixed: results.some((r) => r.fixed), results, count: results.length };
    },
  });
}

export function buildReportTool({ checkpoint, runsDir }) {
  return tool({
    name: TOOL_REPORT,
    description: 'Write the morning report markdown and HTML files.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
    execute: async () => {
      const state = checkpoint.read();
      return writeReports(state, runsDir);
    },
  });
}

export function buildScannerAgent() {
  return agent({
    id: 'scanner-agent',
    name: 'Scanner Agent',
    model: 'echo',
    instructions: 'Run the scan tool on the target repository. Save every finding to checkpoint state with status open.',
    tools: [TOOL_SCAN],
  });
}

export function buildFixerAgent() {
  return agent({
    id: 'fixer-agent',
    name: 'Fixer Agent',
    model: 'echo',
    instructions: 'For each open safe finding, call fixFinding once. Mark fixed only when tests pass. Keep unsafe or failed findings open.',
    tools: [TOOL_FIX],
  });
}

export function buildReporterAgent() {
  return agent({
    id: 'reporter-agent',
    name: 'Reporter Agent',
    model: 'echo',
    instructions: 'Call writeReport to produce runs/morning-report.md and runs/morning-report.html.',
    tools: [TOOL_REPORT],
  });
}

export function buildNightWatchWorkflow({ logger, checkpoint, target, runsDir }) {
  const scanTool = buildScanTool({ checkpoint, target });
  const fixTool = buildFixTool({ logger, checkpoint, target });
  const reportTool = buildReportTool({ checkpoint, runsDir });

  const workflow = defineWorkflow({
    name: 'nightwatch-scan-fix',
    steps: [
      toolStep('scan-step', scanTool),
      agentStep('scanner-agent', buildScannerAgent(), { inline: true }),
      toolStep('fix-step', fixTool),
      agentStep('fixer-agent', buildFixerAgent(), { inline: true }),
      toolStep('report-step', reportTool),
      agentStep('reporter-agent', buildReporterAgent(), { inline: true }),
    ],
    edges: [
      { id: 'e1', source: 'scan-step', target: 'scanner-agent' },
      { id: 'e2', source: 'scanner-agent', target: 'fix-step' },
      { id: 'e3', source: 'fix-step', target: 'fixer-agent' },
      { id: 'e4', source: 'fixer-agent', target: 'report-step' },
      { id: 'e5', source: 'report-step', target: 'reporter-agent' },
    ],
  });

  return { workflow, tools: workflow.tools };
}

/**
 * Deterministic orchestration used by the CLI and tests. It runs the Omega workflow
 * (AgentWorkflowRunner + OmegaRuntime + ToolRegistry) each cycle, where the scanner,
 * fixer and reporter are agents whose tools do the real work. Results flow through
 * checkpoint state so a restarted process resumes without redoing finished work.
 * When Tirion is unavailable it is recorded honestly and safe findings stay open.
 */
export async function runNightWatch({ logger, checkpoint, target, runsDir, useOmegaMemory }) {
  const state = checkpoint.read() || checkpoint.initialState(target);
  state.tirionAvailable = isTirionAvailable();
  checkpoint.write(state);

  logger.step('omega-workflow-start', { target, useOmegaMemory, tirionAvailable: state.tirionAvailable });

  const { workflow, tools } = buildNightWatchWorkflow({ logger, checkpoint, target, runsDir });

  const registry = new ToolRegistry({ validateInput: false });
  for (const toolDef of tools) {
    try {
      registry.register(toolDef);
    } catch {
      // tool already registered under this name; registration order can collide across cycles
    }
  }
  const runtime = new OmegaRuntime({ tools: registry });
  const runner = new AgentWorkflowRunner({ runtime, agents: workflow.agents });

  let runResult;
  try {
    runResult = await runner.run(workflow.workflow, { input: { target } });
  } catch (error) {
    runResult = { status: 'failed', error: error.message };
  }

  logger.step('omega-workflow-complete', {
    target,
    status: runResult.status,
    ...(runResult.error ? { error: runResult.error } : {}),
  });

  const current = checkpoint.read() || state;
  const findings = current.findings || [];
  logger.step('scan-count', {
    findingsCount: findings.length,
    fixedCount: (current.fixedFindingIds || []).length,
    failedCount: (current.failedFindingIds || []).length,
    needsAttentionCount: (current.needsAttentionFindingIds || []).length,
  });

  writeReports(current, runsDir);
  return current;
}

export {
  AgentWorkflowRunner,
  OmegaRuntime,
  ToolRegistry,
  defineWorkflow,
  tool,
  toolStep,
  agentStep,
  agent,
};
