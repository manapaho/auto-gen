import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const SANDBOX_DIR = path.resolve('test_sandbox');
const GEN_STATE_BIN = path.resolve('scripts/gen-state.mjs');
const TEST_MANIFEST = path.join(SANDBOX_DIR, 'test_manifest.json');

// --- SETUP ---
function setup() {
  console.log('🧪 Setting up test sandbox...');
  if (fs.existsSync(SANDBOX_DIR)) fs.rmSync(SANDBOX_DIR, { recursive: true });
  fs.mkdirSync(SANDBOX_DIR);

  const initialManifest = {
    feature_name: "Test Feature",
    current_step_id: "1",
    steps: [
      {
        id: "1",
        name: "Test Step",
        status: "pending",
        outputs: [],
        tasks: [
          {
            id: "1.1",
            description: "Test Task",
            status: "pending",
            manifest_files: [
              { path: path.join(SANDBOX_DIR, "source.txt"), status: "pending", checksum: "", rationale: "test" }
            ]
          }
        ]
      }
    ],
    conflicts: []
  };

  fs.writeFileSync(TEST_MANIFEST, JSON.stringify(initialManifest, null, 2));
  fs.writeFileSync(path.join(SANDBOX_DIR, "source.txt"), "Hello World");
  // Untracked file for discovery test
  fs.writeFileSync(path.join(SANDBOX_DIR, "untracked.txt"), "Secret Data");
  
  // Folder for discovery test
  fs.mkdirSync(path.join(SANDBOX_DIR, "analysis"));
  fs.writeFileSync(path.join(SANDBOX_DIR, "analysis/doc.txt"), "Documentation");
}

// --- TEARDOWN ---
function teardown() {
  console.log('🧹 Cleaning up test sandbox...');
  if (fs.existsSync(SANDBOX_DIR)) fs.rmSync(SANDBOX_DIR, { recursive: true });
}

// --- TEST UTILS ---
function runGenState(cmdArgs) {
  const cmd = `node ${GEN_STATE_BIN} ${cmdArgs} ${TEST_MANIFEST}`;
  try {
    const stdout = execSync(cmd, { encoding: 'utf-8' });
    return { stdout, exitCode: 0 };
  } catch (err) {
    return { stdout: err.stdout || '', exitCode: err.status || 1 };
  }
}

function loadManifest() {
  return JSON.parse(fs.readFileSync(TEST_MANIFEST, 'utf-8'));
}

function saveTestManifest(manifest) {
  fs.writeFileSync(TEST_MANIFEST, JSON.stringify(manifest, null, 2));
}

// --- TEST CASES ---

function testSync() {
  console.log('▶️  Testing "sync" command...');
  runGenState('sync --fix');
  const manifest = loadManifest();
  const file = manifest.steps[0].tasks[0].manifest_files[0];
  
  if (file.status === 'synced' && file.checksum !== "") {
    console.log('   ✅ PASS: Checksum updated and status is synced');
  } else {
    throw new Error('FAILED: sync command did not update manifest correctly');
  }
}

function testAdd() {
  console.log('▶️  Testing "add" command...');
  const newFile = path.join(SANDBOX_DIR, "new_file.txt");
  fs.writeFileSync(newFile, "New Content");
  
  runGenState(`add ${newFile} --task 1.1`);
  const manifest = loadManifest();
  const hasFile = manifest.steps[0].tasks[0].manifest_files.some(f => f.path === newFile);
  
  if (hasFile) {
    console.log('   ✅ PASS: File added to task 1.1');
  } else {
    throw new Error('FAILED: add command did not add file to manifest');
  }
}

function testSyncStaleDetection() {
  console.log('▶️  Testing stale detection...');
  // File was synced in testSync, now mutate it externally
  fs.writeFileSync(path.join(SANDBOX_DIR, "source.txt"), "Modified Content");
  
  // Run sync WITHOUT --fix → should detect stale, exit 1
  // In read-only mode, manifest should NOT be modified
  const manifestBefore = fs.readFileSync(TEST_MANIFEST, 'utf-8');
  const result = runGenState('sync');
  const manifestAfter = fs.readFileSync(TEST_MANIFEST, 'utf-8');
  
  if (result.exitCode === 1) {
    console.log('   ✅ PASS: Stale detected, exit code 1');
  } else {
    throw new Error(`FAILED: Expected exit 1, got exitCode=${result.exitCode}`);
  }

  if (manifestBefore === manifestAfter) {
    console.log('   ✅ PASS: Manifest NOT modified in read-only mode');
  } else {
    throw new Error('FAILED: Manifest was modified without --fix');
  }
  
  // Now fix it
  runGenState('sync --fix');
  const fixedManifest = loadManifest();
  const fixedFile = fixedManifest.steps[0].tasks[0].manifest_files[0];
  if (fixedFile.status === 'synced') {
    console.log('   ✅ PASS: --fix resolved stale to synced');
  } else {
    throw new Error(`FAILED: --fix did not resolve stale. status="${fixedFile.status}"`);
  }
}

function testSyncReadOnly() {
  console.log('▶️  Testing sync read-only (first-time files)...');
  // Add a new file with empty checksum to manifest
  const manifest = loadManifest();
  const newFile = path.join(SANDBOX_DIR, "readonly_test.txt");
  fs.writeFileSync(newFile, "Read Only Test");
  manifest.steps[0].tasks[0].manifest_files.push({
    path: newFile, status: "pending", checksum: "", rationale: "test"
  });
  saveTestManifest(manifest);

  // Run sync WITHOUT --fix → should report drift but NOT populate checksum
  const result = runGenState('sync');
  const afterManifest = loadManifest();
  const testFile = afterManifest.steps[0].tasks[0].manifest_files.find(f => f.path === newFile);

  if (result.exitCode === 1 && testFile.checksum === "" && testFile.status === "pending") {
    console.log('   ✅ PASS: First-time file NOT auto-synced without --fix');
  } else {
    throw new Error(`FAILED: Expected untouched file. checksum="${testFile.checksum}", status="${testFile.status}", exit=${result.exitCode}`);
  }

  // Now fix
  runGenState('sync --fix');
  const fixedManifest = loadManifest();
  const fixedFile = fixedManifest.steps[0].tasks[0].manifest_files.find(f => f.path === newFile);
  if (fixedFile.checksum !== "" && fixedFile.status === "synced") {
    console.log('   ✅ PASS: --fix populated first-time checksum');
  } else {
    throw new Error(`FAILED: --fix didn't sync. checksum="${fixedFile.checksum}", status="${fixedFile.status}"`);
  }
}

function testSyncJsonOutput() {
  console.log('▶️  Testing --json output...');
  // Mutate so we have stale
  fs.writeFileSync(path.join(SANDBOX_DIR, "source.txt"), "JSON Test Content");
  
  const result = runGenState('sync --json');
  let report;
  try {
    report = JSON.parse(result.stdout.trim());
  } catch (e) {
    throw new Error(`FAILED: --json output is not valid JSON: ${result.stdout}`);
  }
  
  if (report.status === 'drift' && Array.isArray(report.stale) && Array.isArray(report.missing) && Array.isArray(report.synced)) {
    console.log('   ✅ PASS: JSON report has correct structure and drift status');
  } else {
    throw new Error(`FAILED: Unexpected JSON report structure: ${JSON.stringify(report)}`);
  }
  
  // Fix for subsequent tests
  runGenState('sync --fix');
}

function testSyncExitCodes() {
  console.log('▶️  Testing exit codes...');
  
  // All synced → exit 0
  const okResult = runGenState('sync');
  if (okResult.exitCode !== 0) {
    throw new Error(`FAILED: Expected exit 0 when synced, got ${okResult.exitCode}`);
  }
  console.log('   ✅ PASS: Exit 0 when all synced');
  
  // Delete a file → exit 1
  fs.unlinkSync(path.join(SANDBOX_DIR, "source.txt"));
  const driftResult = runGenState('sync');
  if (driftResult.exitCode !== 1) {
    throw new Error(`FAILED: Expected exit 1 when file missing, got ${driftResult.exitCode}`);
  }
  console.log('   ✅ PASS: Exit 1 when file missing');
  
  // Recreate for subsequent tests
  fs.writeFileSync(path.join(SANDBOX_DIR, "source.txt"), "Restored");
  runGenState('sync --fix');
}

function testPeek() {
  console.log('▶️  Testing "peek" command...');
  const { stdout } = runGenState(`peek ${path.join(SANDBOX_DIR, "source.txt")}`);
  if (stdout.includes('Peeking at') && stdout.includes('Restored')) {
    console.log('   ✅ PASS: Peek output contains file content');
  } else {
    throw new Error('FAILED: peek command did not return expected output');
  }
}

function testDiscovery() {
  console.log('▶️  Testing "discovery" command...');
  const { stdout } = runGenState('discovery "Secret Data"');
  if (stdout.includes('untracked.txt')) {
    console.log('   ✅ PASS: Discovery found the untracked file via content search');
  } else {
    throw new Error(`FAILED: discovery command did not find untracked file. Output: ${stdout}`);
  }
}

function testDiscoveryJson() {
  console.log('▶️  Testing "discovery --json"...');
  const { stdout } = runGenState('discovery "Secret Data" --json');
  let report;
  try {
    report = JSON.parse(stdout.trim());
  } catch (e) {
    throw new Error(`FAILED: --json output is not valid JSON: ${stdout}`);
  }

  if (Array.isArray(report.tracked) && Array.isArray(report.untracked)) {
    console.log('   ✅ PASS: Discovery JSON has tracked/untracked arrays');
  } else {
    throw new Error(`FAILED: Unexpected structure: ${JSON.stringify(report)}`);
  }

  if (report.untracked.some(f => f.includes('untracked.txt'))) {
    console.log('   ✅ PASS: Untracked file appears in JSON output');
  } else {
    throw new Error(`FAILED: untracked.txt not in results: ${JSON.stringify(report)}`);
  }
}

function testDiscoveryMultiTerm() {
  console.log('▶️  Testing "discovery" multi-term...');
  // Create files with different content
  fs.writeFileSync(path.join(SANDBOX_DIR, "alpha.txt"), "payment processing");
  fs.writeFileSync(path.join(SANDBOX_DIR, "beta.txt"), "invoice handler");

  const { stdout } = runGenState('discovery "payment,invoice" --json');
  const report = JSON.parse(stdout.trim());

  const hasAlpha = report.untracked.some(f => f.includes('alpha.txt'));
  const hasBeta = report.untracked.some(f => f.includes('beta.txt'));

  if (hasAlpha && hasBeta) {
    console.log('   ✅ PASS: Multi-term discovery found both files');
  } else {
    throw new Error(`FAILED: Expected both alpha and beta. Got: ${JSON.stringify(report.untracked)}`);
  }
}

function testRemoveCommand() {
  console.log('▶️  Testing "remove" command...');
  // First add a file so we can remove it
  const tempFile = path.join(SANDBOX_DIR, "to_remove.txt");
  fs.writeFileSync(tempFile, "Remove me");
  runGenState(`add ${tempFile} --task 1.1`);

  // Verify it's there
  let manifest = loadManifest();
  const hasBefore = manifest.steps[0].tasks[0].manifest_files.some(f => f.path === tempFile);
  if (!hasBefore) throw new Error('FAILED: Setup - file not added');

  // Remove it
  runGenState(`remove ${tempFile} --task 1.1`);
  manifest = loadManifest();
  const hasAfter = manifest.steps[0].tasks[0].manifest_files.some(f => f.path === tempFile);

  if (!hasAfter) {
    console.log('   ✅ PASS: File removed from task');
  } else {
    throw new Error('FAILED: File still in manifest after remove');
  }

  // Error case: remove non-existent file
  const { exitCode } = runGenState(`remove nonexistent.txt --task 1.1`);
  if (exitCode !== 0) {
    console.log('   ✅ PASS: Error on removing non-existent file');
  } else {
    throw new Error('FAILED: Did not error on non-existent file');
  }
}

function testReentry() {
  console.log('▶️  Testing "reentry" command...');
  runGenState('reentry --task 1.1 --target-step 1 --reason "Bug found"');
  const manifest = loadManifest();
  
  const sourceTask = manifest.steps[0].tasks.find(t => t.id === "1.1");
  const newTask = manifest.steps[0].tasks.find(t => t.description.includes('Bug found'));
  const conflict = manifest.conflicts?.find(c => c.task_id === "1.1");

  if (sourceTask.status === 're_entry' && newTask && conflict) {
    console.log('   ✅ PASS: Re-entry task injected and conflict registered');
  } else {
    throw new Error('FAILED: reentry command did not update state correctly');
  }
  
  // Reset for subsequent tests
  sourceTask.status = 'pending';
  manifest.conflicts = [];
  manifest.steps[0].tasks = manifest.steps[0].tasks.filter(t => t.id === "1.1");
  saveTestManifest(manifest);
}

function testNextPending() {
  console.log('▶️  Testing "next" (pending task)...');
  const manifest = loadManifest();
  manifest.current_step_id = "1";
  manifest.steps[0].status = 'pending';
  manifest.steps[0].tasks[0].status = 'pending';
  saveTestManifest(manifest);
  
  const { stdout } = runGenState('next --dry-run');
  const result = JSON.parse(stdout.trim());
  
  if (result.action === 'execute' && result.step_id === '1' && result.task_id === '1.1') {
    console.log('   ✅ PASS: next returns execute for pending task');
  } else {
    throw new Error(`FAILED: Expected execute action, got: ${JSON.stringify(result)}`);
  }
}

function testNextAdvance() {
  console.log('▶️  Testing "next" (auto-advance)...');
  const manifest = loadManifest();
  manifest.current_step_id = "1";
  manifest.steps[0].tasks[0].status = 'completed';
  if (manifest.steps.length < 2) {
    manifest.steps.push({
      id: "2",
      name: "Test Step 2",
      status: "pending",
      outputs: [],
      tasks: [{ id: "2.1", description: "Second task", status: "pending", manifest_files: [] }]
    });
  }
  saveTestManifest(manifest);
  
  const { stdout } = runGenState('next');
  const result = JSON.parse(stdout.trim());
  
  if (result.action === 'execute' && result.step_id === '2' && result.task_id === '2.1') {
    console.log('   ✅ PASS: next auto-advances and returns step 2 task');
  } else {
    throw new Error(`FAILED: Expected auto-advance to step 2, got: ${JSON.stringify(result)}`);
  }
  
  const updated = loadManifest();
  if (updated.current_step_id === '2' && updated.steps[0].status === 'completed') {
    console.log('   ✅ PASS: manifest current_step_id advanced to "2"');
  } else {
    throw new Error(`FAILED: Manifest not updated. current_step_id=${updated.current_step_id}`);
  }
}

function testNextBlocked() {
  console.log('▶️  Testing "next" (blocked/re_entry)...');
  const manifest = loadManifest();
  manifest.current_step_id = "1";
  manifest.steps[0].status = 'pending';
  manifest.steps[0].tasks[0].status = 're_entry';
  manifest.conflicts = [{ task_id: "1.1", reason: "Test block", blocked_by: "0.1" }];
  saveTestManifest(manifest);
  
  const { stdout } = runGenState('next --dry-run');
  const result = JSON.parse(stdout.trim());
  
  if (result.action === 'blocked' && result.conflicts.length > 0) {
    console.log('   ✅ PASS: next returns blocked with conflicts');
  } else {
    throw new Error(`FAILED: Expected blocked action, got: ${JSON.stringify(result)}`);
  }
  
  // Reset
  manifest.steps[0].tasks[0].status = 'pending';
  manifest.conflicts = [];
  saveTestManifest(manifest);
}

function testNextDone() {
  console.log('▶️  Testing "next" (done)...');
  const manifest = loadManifest();
  const lastStep = manifest.steps[manifest.steps.length - 1];
  manifest.current_step_id = lastStep.id;
  for (const t of lastStep.tasks) { t.status = 'completed'; }
  saveTestManifest(manifest);
  
  const { stdout } = runGenState('next');
  const result = JSON.parse(stdout.trim());
  
  if (result.action === 'done') {
    console.log('   ✅ PASS: next returns done at final step');
  } else {
    throw new Error(`FAILED: Expected done action, got: ${JSON.stringify(result)}`);
  }
  
  // Reset
  manifest.current_step_id = "1";
  for (const t of lastStep.tasks) { t.status = 'pending'; }
  saveTestManifest(manifest);
}

function testNextHITLGate() {
  console.log('▶️  Testing "next" (HITL gate blocks)...');
  const manifest = loadManifest();
  // Create a HITL step with validated: false and completed tasks
  manifest.current_step_id = "1";
  manifest.steps[0].validated = false;
  manifest.steps[0].tasks[0].status = 'completed';
  saveTestManifest(manifest);

  const { stdout } = runGenState('next --dry-run');
  const result = JSON.parse(stdout.trim());

  if (result.action === 'blocked' && result.reason.includes('HITL gate')) {
    console.log('   ✅ PASS: next blocks on unvalidated HITL step');
  } else {
    throw new Error(`FAILED: Expected HITL block, got: ${JSON.stringify(result)}`);
  }

  // Now validate it and verify advance
  manifest.steps[0].validated = true;
  saveTestManifest(manifest);

  const { stdout: stdout2 } = runGenState('next --dry-run');
  const result2 = JSON.parse(stdout2.trim());

  if (result2.action === 'advance') {
    console.log('   ✅ PASS: next advances after validation');
  } else {
    throw new Error(`FAILED: Expected advance after validation, got: ${JSON.stringify(result2)}`);
  }

  // Cleanup
  delete manifest.steps[0].validated;
  manifest.steps[0].tasks[0].status = 'pending';
  saveTestManifest(manifest);
}

function testNextOutputVerification() {
  console.log('▶️  Testing "next" (output file verification)...');
  const manifest = loadManifest();
  manifest.current_step_id = "1";
  manifest.steps[0].outputs = [path.join(SANDBOX_DIR, "required_output.md")];
  manifest.steps[0].tasks[0].status = 'completed';
  saveTestManifest(manifest);

  // Output file does NOT exist → should block
  const { stdout } = runGenState('next --dry-run');
  const result = JSON.parse(stdout.trim());

  if (result.action === 'blocked' && result.missing_outputs && result.missing_outputs.length > 0) {
    console.log('   ✅ PASS: next blocks when output file is missing');
  } else {
    throw new Error(`FAILED: Expected block on missing output, got: ${JSON.stringify(result)}`);
  }

  // Create the output file → should advance
  fs.writeFileSync(path.join(SANDBOX_DIR, "required_output.md"), "Output content");

  const { stdout: stdout2 } = runGenState('next --dry-run');
  const result2 = JSON.parse(stdout2.trim());

  if (result2.action === 'advance') {
    console.log('   ✅ PASS: next advances when output file exists');
  } else {
    throw new Error(`FAILED: Expected advance, got: ${JSON.stringify(result2)}`);
  }

  // Cleanup
  manifest.steps[0].outputs = [];
  manifest.steps[0].tasks[0].status = 'pending';
  saveTestManifest(manifest);
  fs.unlinkSync(path.join(SANDBOX_DIR, "required_output.md"));
}

function testStatusCommand() {
  console.log('▶️  Testing "status" command...');
  
  const { stdout: out1 } = runGenState('status --task 1.1 --set in_progress');
  const r1 = JSON.parse(out1.trim());
  if (r1.old_status === 'pending' && r1.new_status === 'in_progress') {
    console.log('   ✅ PASS: status changed pending → in_progress');
  } else {
    throw new Error(`FAILED: Unexpected status result: ${JSON.stringify(r1)}`);
  }
  
  const manifest = loadManifest();
  if (manifest.steps[0].status === 'in_progress') {
    console.log('   ✅ PASS: parent step auto-set to in_progress');
  } else {
    throw new Error(`FAILED: Parent step not updated. status=${manifest.steps[0].status}`);
  }
  
  const { stdout: out2 } = runGenState('status --task 1.1 --set completed');
  const r2 = JSON.parse(out2.trim());
  if (r2.old_status === 'in_progress' && r2.new_status === 'completed') {
    console.log('   ✅ PASS: status changed in_progress → completed');
  } else {
    throw new Error(`FAILED: Unexpected status result: ${JSON.stringify(r2)}`);
  }
  
  const { exitCode } = runGenState('status --task 1.1 --set invalid_state');
  if (exitCode !== 0) {
    console.log('   ✅ PASS: invalid status rejected');
  } else {
    throw new Error('FAILED: Invalid status was accepted');
  }
  
  // Reset
  manifest.steps[0].tasks[0].status = 'pending';
  manifest.steps[0].status = 'pending';
  saveTestManifest(manifest);
}

function testValidateCommand() {
  console.log('▶️  Testing "validate" command...');
  const manifest = loadManifest();
  manifest.steps[0].validated = false;
  saveTestManifest(manifest);

  const { stdout, exitCode } = runGenState('validate --step 1');
  if (exitCode !== 0) {
    throw new Error(`FAILED: validate command exited with ${exitCode}`);
  }
  const result = JSON.parse(stdout.trim());
  if (result.step_id === '1' && result.validated === true) {
    console.log('   ✅ PASS: validate sets validated=true');
  } else {
    throw new Error(`FAILED: Unexpected result: ${JSON.stringify(result)}`);
  }

  const updated = loadManifest();
  if (updated.steps[0].validated === true) {
    console.log('   ✅ PASS: validated field persisted in manifest');
  } else {
    throw new Error('FAILED: validated not persisted');
  }

  // Error case: step without validated field
  delete updated.steps[0].validated;
  saveTestManifest(updated);
  const { exitCode: errCode } = runGenState('validate --step 1');
  if (errCode !== 0) {
    console.log('   ✅ PASS: Error on step without validation gate');
  } else {
    throw new Error('FAILED: Did not error on step without validated field');
  }
}

function testReentryRouting() {
  console.log('▶️  Testing re-entry routing (current_step_id rewind)...');
  // Build a 3-step manifest
  const routingManifest = {
    feature_name: "Routing Test",
    current_step_id: "6",
    steps: [
      {
        id: "4", name: "Data Extraction", status: "completed",
        outputs: ["analysis_data_dictionary.md"],
        tasks: [{ id: "4.1", description: "Extract", status: "completed", manifest_files: [] }]
      },
      {
        id: "5", name: "Logic ID", status: "completed",
        outputs: ["analysis_validation_logic.md"],
        tasks: [{
          id: "5.1", description: "Logic", status: "completed",
          manifest_files: [
            { path: "analysis_data_dictionary.md", status: "synced", checksum: "abc123", rationale: "" }
          ]
        }]
      },
      {
        id: "6", name: "Workflow", status: "in_progress",
        outputs: [],
        tasks: [{
          id: "6.1", description: "Workflows", status: "in_progress",
          manifest_files: [
            { path: "analysis_data_dictionary.md", status: "synced", checksum: "abc123", rationale: "" },
            { path: "analysis_validation_logic.md", status: "synced", checksum: "def456", rationale: "" }
          ]
        }]
      }
    ],
    conflicts: []
  };
  saveTestManifest(routingManifest);

  // Trigger re-entry from 6.1 back to step 4
  runGenState('reentry --task 6.1 --target-step 4 --reason "Missing entity"');
  const result = loadManifest();

  // Verify current_step_id rewound to "4"
  if (result.current_step_id === '4') {
    console.log('   ✅ PASS: current_step_id rewound to target step "4"');
  } else {
    throw new Error(`FAILED: Expected current_step_id="4", got "${result.current_step_id}"`);
  }

  // Verify next surfaces the re-entry task in step 4
  const { stdout } = runGenState('next --dry-run');
  const nextResult = JSON.parse(stdout.trim());

  if (nextResult.action === 'execute' && nextResult.step_id === '4' && nextResult.description.includes('RE-ENTRY')) {
    console.log('   ✅ PASS: next surfaces re-entry task in step 4');
  } else {
    throw new Error(`FAILED: Expected execute on re-entry task, got: ${JSON.stringify(nextResult)}`);
  }
}

function testCascadingReentry() {
  console.log('▶️  Testing cascading re-entry...');
  // Build a 3-step manifest: step 4 (outputs data_dict) -> step 5 (uses data_dict) -> step 6 (source)
  const cascadeManifest = {
    feature_name: "Cascade Test",
    current_step_id: "6",
    steps: [
      {
        id: "4", name: "Data Extraction", status: "completed",
        outputs: ["analysis_data_dictionary.md"],
        tasks: [{ id: "4.1", description: "Extract", status: "completed", manifest_files: [] }]
      },
      {
        id: "5", name: "Logic ID", status: "completed",
        outputs: ["analysis_validation_logic.md"],
        tasks: [{
          id: "5.1", description: "Logic", status: "completed",
          manifest_files: [
            { path: "analysis_data_dictionary.md", status: "synced", checksum: "abc123", rationale: "" }
          ]
        }]
      },
      {
        id: "6", name: "Workflow", status: "in_progress",
        outputs: [],
        tasks: [{
          id: "6.1", description: "Workflows", status: "in_progress",
          manifest_files: [
            { path: "analysis_data_dictionary.md", status: "synced", checksum: "abc123", rationale: "" },
            { path: "analysis_validation_logic.md", status: "synced", checksum: "def456", rationale: "" }
          ]
        }]
      }
    ],
    conflicts: []
  };
  saveTestManifest(cascadeManifest);

  // Trigger re-entry from 6.1 back to step 4
  runGenState('reentry --task 6.1 --target-step 4 --reason "Missing entity"');
  const result = loadManifest();

  // Step 5 task 5.1 should be cascaded to re_entry
  const step5Task = result.steps[1].tasks[0];
  if (step5Task.status !== 're_entry') {
    throw new Error(`FAILED: Step 5 task should be re_entry, got "${step5Task.status}"`);
  }
  console.log('   ✅ PASS: Step 5 task cascaded to re_entry');

  // Step 5's manifest_file referencing data_dict should be stale
  const dataFile = step5Task.manifest_files.find(f => f.path === 'analysis_data_dictionary.md');
  if (dataFile.status !== 'stale') {
    throw new Error(`FAILED: data_dictionary file should be stale, got "${dataFile.status}"`);
  }
  console.log('   ✅ PASS: Cascaded file marked as stale');

  // Should have conflicts for both 6.1 (source) and 5.1 (cascade)
  const conflicts = result.conflicts;
  const sourceConflict = conflicts.find(c => c.task_id === '6.1');
  const cascadeConflict = conflicts.find(c => c.task_id === '5.1');
  if (sourceConflict && cascadeConflict) {
    console.log('   ✅ PASS: Conflicts registered for source and cascaded tasks');
  } else {
    throw new Error(`FAILED: Expected 2 conflicts, got: ${JSON.stringify(conflicts)}`);
  }
}

// --- EXECUTION ---
try {
  setup();
  testSync();
  testAdd();
  testSyncStaleDetection();
  testSyncReadOnly();
  testSyncJsonOutput();
  testSyncExitCodes();
  testPeek();
  testDiscovery();
  testDiscoveryJson();
  testDiscoveryMultiTerm();
  testRemoveCommand();
  testReentry();
  testNextPending();
  testNextAdvance();
  testNextBlocked();
  testNextDone();
  testNextHITLGate();
  testNextOutputVerification();
  testStatusCommand();
  testValidateCommand();
  testReentryRouting();
  testCascadingReentry();
  console.log('\n✨ ALL TESTS PASSED! ✨');
} catch (err) {
  console.error('\n❌ TEST SUITE FAILED!');
  console.error(err.message);
  process.exit(1);
} finally {
  teardown();
}
