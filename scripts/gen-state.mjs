#!/usr/bin/env node

/**
 * GEN-STATE: Unified Feature Manifest Tool
 * Usage: node scripts/gen-state.mjs [command] [args]
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_MANIFEST = 'feature_manifest.json';
const args = process.argv.slice(2);
const command = args[0];

if (!command || ['help', '--help', '-h'].includes(command)) {
  showHelp();
  process.exit(0);
}

// Global Config
const MANIFEST_PATH = args.find(arg => arg.endsWith('.json')) || DEFAULT_MANIFEST;

// Commands Dispatch
switch (command) {
  case 'sync':
    syncCommand();
    break;
  case 'reentry':
  case 're-entry':
    reentryCommand();
    break;
  case 'next':
    nextCommand();
    break;
  case 'status':
    statusCommand();
    break;
  case 'peek':
    peekCommand();
    break;
  case 'discovery':
    discoveryCommand();
    break;
  case 'add':
    addCommand();
    break;
  case 'remove':
    removeCommand();
    break;
  case 'validate':
    validateCommand();
    break;
  default:
    console.error(`Error: Unknown command "${command}". Run "gen-state help" for usage.`);
    process.exit(1);
}

// --- COMMAND IMPLEMENTATIONS ---

function syncCommand() {
  const IS_FIX = args.includes('--fix');
  const IS_VERBOSE = args.includes('--verbose');
  const IS_JSON = args.includes('--json');

  if (!fs.existsSync(MANIFEST_PATH)) {
    if (IS_JSON) {
      console.log(JSON.stringify({ status: 'error', reason: `Manifest not found at ${MANIFEST_PATH}` }));
    } else {
      console.error(`Error: Manifest file not found at ${MANIFEST_PATH}`);
    }
    process.exit(2);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
  const manifestFilesSet = getAllManifestFiles(manifest);

  // Report accumulators
  const report = { status: 'ok', missing: [], stale: [], synced: [], untracked: [] };

  if (!IS_JSON) console.log(`🚀 Syncing manifest: ${MANIFEST_PATH} ${IS_FIX ? '[FIX MODE]' : ''}`);

  // 1. Audit Task Files
  for (const step of manifest.steps || []) {
    for (const task of step.tasks || []) {
      for (const file of task.manifest_files || []) {
        const currentChecksum = getChecksum(file.path);

        if (currentChecksum === null) {
          // File does not exist on disk
          report.missing.push(file.path);
          if (!IS_JSON) console.warn(`⚠️  File missing: ${file.path}`);
          if (IS_FIX && file.status !== 'missing') {
            file.status = 'missing';
          }
        } else if (file.checksum !== '' && file.checksum !== currentChecksum) {
          // File exists, was previously synced, but content changed externally → STALE
          report.stale.push(file.path);
          if (!IS_JSON) console.warn(`🔄 Stale file detected: ${file.path}`);
          if (IS_FIX) {
            file.checksum = currentChecksum;
            file.status = 'synced';
            report.synced.push(file.path);
          }
        } else if (file.checksum === '' && currentChecksum !== null) {
          // File exists, never synced before
          if (IS_FIX) {
            // First sync — populate checksum
            file.checksum = currentChecksum;
            file.status = 'synced';
            report.synced.push(file.path);
            if (IS_VERBOSE && !IS_JSON) console.log(`✅ First sync: ${file.path}`);
          } else {
            // Read-only mode: report as needing sync but don't mutate
            report.stale.push(file.path);
            if (IS_VERBOSE && !IS_JSON) console.log(`📋 Needs first sync: ${file.path}`);
          }
        } else if (file.checksum === currentChecksum) {
          // Already synced and matching
          report.synced.push(file.path);
        } else {
          report.synced.push(file.path);
        }
      }
    }
  }

  // 2. Detect Untracked (Discovery Helper)
  const TRACKED_DIRS = ['analysis', 'design'];
  TRACKED_DIRS.forEach(dir => {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir, { recursive: true });
      files.forEach(f => {
        const fullPath = path.join(dir, f);
        if (fs.statSync(fullPath).isFile() && !manifestFilesSet.has(fullPath)) {
          report.untracked.push(fullPath);
          if (!IS_JSON) console.warn(`👀 Untracked file detected: ${fullPath} (Use "gen-state add" to track)`);
        }
      });
    }
  });

  // 3. Determine overall status
  if (report.missing.length > 0 || report.stale.length > 0) {
    report.status = 'drift';
  }
  // If --fix was used and resolved all stale, re-evaluate
  if (IS_FIX && report.stale.length > 0) {
    report.stale = [];
    report.status = report.missing.length > 0 ? 'drift' : 'ok';
  }

  // 4. Save ONLY if --fix
  if (IS_FIX) {
    saveManifest(manifest);
    if (!IS_JSON) console.log(`✅ Manifest updated and synced.`);
  } else if (report.status !== 'ok') {
    if (!IS_JSON) console.log(`ℹ️  Drift detected. Use --fix to resolve.`);
  } else {
    if (!IS_JSON) console.log(`✨ Manifest is already in sync.`);
  }

  // 5. Output
  if (IS_JSON) {
    console.log(JSON.stringify(report));
  }

  // 6. Exit code
  process.exit(report.status === 'ok' ? 0 : 1);
}

function reentryCommand() {
  const taskId = getArg('--task');
  const targetStepId = getArg('--target-step');
  const reason = getArg('--reason');

  if (!taskId || !targetStepId || !reason) {
    console.error('Usage: gen-state reentry --task [id] --target-step [n] --reason "[reason]"');
    process.exit(1);
  }

  const manifest = loadManifest();
  let sourceTask = null;
  let sourceStepIdx = -1;

  for (let i = 0; i < manifest.steps.length; i++) {
    const task = (manifest.steps[i].tasks || []).find(t => t.id === taskId);
    if (task) {
      sourceTask = task;
      sourceStepIdx = i;
      break;
    }
  }

  if (!sourceTask) {
    console.error(`Error: Task ${taskId} not found.`);
    process.exit(1);
  }

  sourceTask.status = 're_entry';

  const targetStepIdx = manifest.steps.findIndex(s => s.id === targetStepId);
  const targetStep = manifest.steps[targetStepIdx];
  if (!targetStep) {
    console.error(`Error: Target step ${targetStepId} not found.`);
    process.exit(1);
  }

  const reEntryId = `${targetStepId}.${targetStep.tasks.length + 1}`;
  const newTask = {
    id: reEntryId,
    description: `[RE-ENTRY] From ${taskId}: ${reason}`,
    status: 'pending',
    manifest_files: []
  };
  targetStep.tasks.push(newTask);
  targetStep.status = 'pending';

  manifest.conflicts = manifest.conflicts || [];
  manifest.conflicts.push({
    task_id: taskId,
    reason: reason,
    blocked_by: reEntryId
  });

  // Cascading invalidation: walk steps between target and source
  const targetOutputs = targetStep.outputs || [];
  if (targetOutputs.length > 0 && targetStepIdx < sourceStepIdx) {
    for (let i = targetStepIdx + 1; i <= sourceStepIdx; i++) {
      const step = manifest.steps[i];
      for (const task of (step.tasks || [])) {
        if (task.id === taskId) continue; // Skip the source task itself (already re_entry)
        const affected = (task.manifest_files || []).filter(f => targetOutputs.includes(f.path));
        if (affected.length > 0) {
          affected.forEach(f => { f.status = 'stale'; });
          if (task.status !== 're_entry') {
            task.status = 're_entry';
            manifest.conflicts.push({
              task_id: task.id,
              reason: `Cascade: outputs of step ${targetStepId} invalidated`,
              blocked_by: reEntryId
            });
          }
        }
      }
    }
  }

  // Rewind pipeline to the target step so `next` surfaces the re-entry task
  manifest.current_step_id = targetStepId;

  saveManifest(manifest);
  console.log(`✅ Re-entry triggered: Task ${taskId} -> status: re_entry. New task: ${reEntryId}. Pipeline rewound to step ${targetStepId}.`);
}

function peekCommand() {
  const filePath = args[1];
  if (!filePath) {
    console.error('Usage: asq-state peek [filepath]');
    process.exit(1);
  }

  if (!fs.existsSync(filePath)) {
    console.error(`Error: File not found at ${filePath}`);
    process.exit(1);
  }

  const content = fs.readFileSync(filePath, 'utf-8');
  let lines = content.split('\n');
  if (lines[lines.length - 1] === '' && lines.length > 1) lines.pop();

  console.log(`🔍 Peeking at ${filePath} (first 50 lines)`);
  console.log('---');
  lines.slice(0, 50).forEach((line, i) => console.log(`${String(i + 1).padStart(2, ' ')}: ${line}`));
  console.log('---');
  if (lines.length > 50) console.log(`[Truncated: ${lines.length - 50} more lines]`);

  if (['.js', '.ts', '.mjs'].some(ext => filePath.endsWith(ext))) {
    const exports = lines.filter(line => line.startsWith('export '));
    if (exports.length > 0) {
      console.log(`🚀 Potential Exports Detected:`);
      exports.forEach(exp => console.log(` - ${exp.trim()}`));
    }
  }
}

function discoveryCommand() {
  const IS_JSON = args.includes('--json');
  const includeArg = getArg('--include');
  const includeExts = includeArg ? includeArg.split(',').map(e => e.trim()) : [];

  // Support multi-term queries: "payment,invoice,subscription"
  const rawQuery = args[1] || '';
  const queries = rawQuery.split(',').map(q => q.trim()).filter(Boolean);

  if (!IS_JSON) console.log(`🔍 Discovery Mode: Searching for ${queries.length ? `"${queries.join('", "')}"` : 'all files'} across project...`);

  const excludeDirs = ['node_modules', '.git', 'dist'];
  const results = [];

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const res = path.resolve(dir, entry.name);
      if (entry.isDirectory()) {
        if (!excludeDirs.includes(entry.name)) walk(res);
      } else {
        const relPath = path.relative(process.cwd(), res);

        // File extension filter
        if (includeExts.length > 0 && !includeExts.some(ext => relPath.endsWith(ext))) {
          continue;
        }

        // Match: any query term found in path or content
        if (queries.length === 0 || queries.some(q => relPath.includes(q) || fileContains(res, q))) {
          results.push(relPath);
        }
      }
    }
  }

  walk(process.cwd());

  const manifest = loadManifest();
  const manifestFiles = getAllManifestFiles(manifest);

  const tracked = results.filter(f => manifestFiles.has(f));
  const untracked = results.filter(f => !manifestFiles.has(f));

  if (IS_JSON) {
    console.log(JSON.stringify({ tracked, untracked }));
  } else {
    if (untracked.length === 0) {
      console.log('✨ All discovered files are already in manifest.');
    } else {
      console.log(`📌 Found ${untracked.length} untracked files:`);
      untracked.slice(0, 20).forEach(f => console.log(` - ${f}`));
      if (untracked.length > 20) console.log(`...and ${untracked.length - 20} more.`);
    }
  }
}

function addCommand() {
  const filePath = args[1];
  const taskId = getArg('--task');

  if (!filePath || !taskId) {
    console.error('Usage: asq-state add [filepath] --task [id]');
    process.exit(1);
  }

  if (!fs.existsSync(filePath)) {
    console.error(`Error: File not found "${filePath}"`);
    process.exit(1);
  }

  const manifest = loadManifest();
  let targetTask = null;

  for (const step of manifest.steps) {
    const t = step.tasks.find(tk => tk.id === taskId);
    if (t) {
      targetTask = t;
      break;
    }
  }

  if (!targetTask) {
    console.error(`Error: Task "${taskId}" not found in manifest.`);
    process.exit(1);
  }

  if (targetTask.manifest_files.some(f => f.path === filePath)) {
    console.log(`ℹ️  File "${filePath}" is already in task "${taskId}".`);
    return;
  }

  targetTask.manifest_files.push({
    path: filePath,
    status: 'synced',
    checksum: getChecksum(filePath),
    rationale: "Added via discovery"
  });

  saveManifest(manifest);
  console.log(`✅ Added "${filePath}" to Task "${taskId}"`);
}

function removeCommand() {
  const filePath = args[1];
  const taskId = getArg('--task');

  if (!filePath || !taskId) {
    console.error('Usage: gen-state remove [filepath] --task [id]');
    process.exit(1);
  }

  const manifest = loadManifest();
  let targetTask = null;

  for (const step of manifest.steps) {
    const t = step.tasks.find(tk => tk.id === taskId);
    if (t) {
      targetTask = t;
      break;
    }
  }

  if (!targetTask) {
    console.error(`Error: Task "${taskId}" not found in manifest.`);
    process.exit(1);
  }

  const fileIndex = targetTask.manifest_files.findIndex(f => f.path === filePath);
  if (fileIndex === -1) {
    console.error(`Error: File "${filePath}" not found in task "${taskId}".`);
    process.exit(1);
  }

  targetTask.manifest_files.splice(fileIndex, 1);
  saveManifest(manifest);
  console.log(`✅ Removed "${filePath}" from Task "${taskId}"`);
}

function validateCommand() {
  const stepId = getArg('--step');

  if (!stepId) {
    console.error('Usage: gen-state validate --step [id]');
    process.exit(1);
  }

  const manifest = loadManifest();
  const step = manifest.steps.find(s => s.id === stepId);

  if (!step) {
    console.error(`Error: Step "${stepId}" not found in manifest.`);
    process.exit(1);
  }

  if (!('validated' in step)) {
    console.error(`Error: Step "${stepId}" does not have a validation gate.`);
    process.exit(1);
  }

  step.validated = true;
  saveManifest(manifest);
  console.log(JSON.stringify({ step_id: stepId, validated: true }));
}


function nextCommand() {
  const IS_DRY_RUN = args.includes('--dry-run');
  const manifest = loadManifest();
  const result = evaluateNext(manifest);

  // Auto-advance: if current step is complete, bump to next step and re-evaluate
  if (result.action === 'advance' && !IS_DRY_RUN) {
    const currentStep = manifest.steps.find(s => s.id === manifest.current_step_id);
    if (currentStep) currentStep.status = 'completed';

    const stepIds = manifest.steps.map(s => s.id);
    const currentIdx = stepIds.indexOf(manifest.current_step_id);
    if (currentIdx < stepIds.length - 1) {
      manifest.current_step_id = stepIds[currentIdx + 1];
      saveManifest(manifest);
      // Re-evaluate after advance
      const newResult = evaluateNext(manifest);
      console.log(JSON.stringify(newResult));
    } else {
      // Past last step
      manifest.current_step_id = stepIds[stepIds.length - 1];
      saveManifest(manifest);
      console.log(JSON.stringify({ action: 'done' }));
    }
  } else {
    console.log(JSON.stringify(result));
  }
}

function evaluateNext(manifest) {
  const currentStepId = manifest.current_step_id;
  const currentStep = manifest.steps.find(s => s.id === currentStepId);

  if (!currentStep) {
    return { action: 'done' };
  }

  const tasks = currentStep.tasks || [];
  if (tasks.length === 0) {
    return { action: 'advance', step_id: currentStepId, reason: 'No tasks defined for this step' };
  }

  // Check for blocked (re_entry) tasks
  const reentryTasks = tasks.filter(t => t.status === 're_entry');
  if (reentryTasks.length > 0) {
    const relatedConflicts = (manifest.conflicts || []).filter(c =>
      reentryTasks.some(t => t.id === c.task_id)
    );
    return {
      action: 'blocked',
      step_id: currentStepId,
      task_id: reentryTasks[0].id,
      reason: `${reentryTasks.length} task(s) in re_entry state`,
      conflicts: relatedConflicts
    };
  }

  // Check for stale/missing files in active tasks
  for (const task of tasks) {
    if (task.status === 'pending' || task.status === 'in_progress') {
      const problematicFiles = (task.manifest_files || []).filter(
        f => f.status === 'stale' || f.status === 'missing'
      );
      if (problematicFiles.length > 0) {
        return {
          action: 'reconcile',
          step_id: currentStepId,
          task_id: task.id,
          reason: `${problematicFiles.length} file(s) need attention`,
          files: problematicFiles.map(f => ({ path: f.path, status: f.status }))
        };
      }
    }
  }

  // Check for in_progress tasks → resume
  const inProgressTask = tasks.find(t => t.status === 'in_progress');
  if (inProgressTask) {
    return {
      action: 'execute',
      step_id: currentStepId,
      task_id: inProgressTask.id,
      description: inProgressTask.description,
      manifest_files: (inProgressTask.manifest_files || []).map(f => f.path)
    };
  }

  // Check for pending tasks → start first one
  const pendingTask = tasks.find(t => t.status === 'pending');
  if (pendingTask) {
    return {
      action: 'execute',
      step_id: currentStepId,
      task_id: pendingTask.id,
      description: pendingTask.description,
      manifest_files: (pendingTask.manifest_files || []).map(f => f.path)
    };
  }

  // All tasks completed → check gates before advancing
  const allCompleted = tasks.every(t => t.status === 'completed');
  if (allCompleted) {
    // HITL gate: block if step requires validation and hasn't been validated
    if ('validated' in currentStep && currentStep.validated !== true) {
      return {
        action: 'blocked',
        step_id: currentStepId,
        reason: 'HITL gate: awaiting user validation. Run `gen-state validate --step ' + currentStepId + '` after review.'
      };
    }

    // Output verification: check all declared outputs exist on disk
    const declaredOutputs = currentStep.outputs || [];
    const missingOutputs = declaredOutputs.filter(f => !fs.existsSync(f));
    if (missingOutputs.length > 0) {
      return {
        action: 'blocked',
        step_id: currentStepId,
        reason: `${missingOutputs.length} declared output(s) missing from disk`,
        missing_outputs: missingOutputs
      };
    }

    return { action: 'advance', step_id: currentStepId, reason: 'All tasks completed' };
  }

  // Fallback
  return { action: 'blocked', step_id: currentStepId, reason: 'Unhandled task state combination' };
}

function statusCommand() {
  const taskId = getArg('--task');
  const newStatus = getArg('--set');
  const VALID_STATUSES = ['pending', 'in_progress', 'completed', 're_entry'];

  if (!taskId || !newStatus) {
    console.error('Usage: gen-state status --task [id] --set [status]');
    console.error(`  Valid statuses: ${VALID_STATUSES.join(', ')}`);
    process.exit(1);
  }

  if (!VALID_STATUSES.includes(newStatus)) {
    console.error(`Error: Invalid status "${newStatus}". Valid: ${VALID_STATUSES.join(', ')}`);
    process.exit(1);
  }

  const manifest = loadManifest();
  let targetTask = null;
  let parentStep = null;

  for (const step of manifest.steps) {
    const task = (step.tasks || []).find(t => t.id === taskId);
    if (task) {
      targetTask = task;
      parentStep = step;
      break;
    }
  }

  if (!targetTask) {
    console.error(`Error: Task "${taskId}" not found in manifest.`);
    process.exit(1);
  }

  const oldStatus = targetTask.status;
  targetTask.status = newStatus;

  // If setting a task to in_progress, also set the parent step
  if (newStatus === 'in_progress' && parentStep.status === 'pending') {
    parentStep.status = 'in_progress';
  }

  saveManifest(manifest);
  console.log(JSON.stringify({ task_id: taskId, old_status: oldStatus, new_status: newStatus }));
}

// --- UTILS ---

function getChecksum(filePath) {
  try {
    const buffer = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(buffer).digest('hex');
  } catch { return null; }
}

function getAllManifestFiles(manifest) {
  const files = new Set();
  manifest.steps?.forEach(s => s.tasks?.forEach(t => t.manifest_files?.forEach(f => files.add(f.path))));
  return files;
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`Error: Manifest not found at ${MANIFEST_PATH}`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
}

function saveManifest(manifest) {
  manifest.last_updated = new Date().toISOString();
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

function getArg(flag) {
  const index = args.indexOf(flag);
  if (index !== -1 && args[index + 1]) return args[index + 1];
  const complex = args.find(a => a.startsWith(flag + '='));
  return complex ? complex.split('=')[1] : null;
}

function fileContains(filePath, query) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return content.includes(query);
  } catch { return false; }
}

function showHelp() {
  console.log(`
GEN-STATE (v3.1) - Unified Manifest Tool

Commands:
  sync [--fix] [--verbose] [--json]
                            Audit checksums and file status.
                            Default: read-only audit (no writes), exits 1 on drift.
                            --fix: resolve stale files, populate first-time checksums.
                            --json: output structured JSON report.
                            Exit codes: 0=ok, 1=drift, 2=manifest missing.
  next [--dry-run]          Evaluate state and output the next action as JSON.
                            Auto-advances when all tasks in a step are completed.
                            Enforces HITL gates (validated field) and output
                            file existence before advancing.
                            --dry-run: preview without modifying manifest.
  status --task [id] --set [status]
                            Set a task's status. Valid: pending, in_progress,
                            completed, re_entry.
  validate --step [id]      Set validated=true on a HITL step (e.g. step 7).
  reentry --task [id] --target-step [n] --reason "[reason]"
                            Roll back to an earlier step with a blocked task.
                            Rewinds current_step_id to the target step.
  peek [file]               Read the first 50 lines of a file (safe exploration).
  discovery [query] [--json] [--include ext1,ext2]
                            Search for untracked files in the project.
                            Supports comma-separated multi-term queries.
                            --json: output structured JSON { tracked, untracked }.
                            --include: filter by file extensions (e.g. ".ts,.md").
  add [file] --task [id]    Add a specific file to a manifest task.
  remove [file] --task [id] Remove a file from a manifest task.
  help                      Show this message.
  `);
}
