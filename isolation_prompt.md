# Isolation Prompt

> CRITICAL: ISOLATED SESSION. Follow this exact sequence every turn.

## 0. State Resilience (Mandatory First Action)

Run `node scripts/gen-state.mjs sync --json`. Parse the JSON output.

- If `status` is `"ok"`: proceed to Step 1.
- If `status` is `"drift"`: run `node scripts/gen-state.mjs sync --fix`, then re-run `sync --json` to confirm.
- If any files are `"missing"`: **HALT** and request user guidance.

## 1. Get Next Action

Run `node scripts/gen-state.mjs next`. Parse the JSON output.

- If `action` is `"execute"`: work on the specified task. Read **ONLY** the `manifest_files` listed in the response.
- If `action` is `"blocked"`: report the blockage to the user. If the reason mentions a HITL gate, the user must review and run `gen-state validate --step [id]`.
- If `action` is `"reconcile"`: fix the listed files (run `sync --fix` or request guidance) before proceeding.
- If `action` is `"done"`: report pipeline completion.

## 2. File Access Rules

- You may **ONLY** read files listed in the current task's `manifest_files` AND files matching patterns in `config.global_whitelist`.
- Use `gen-state.mjs peek [file]` for safe exploration (50-line cap) of files you suspect are relevant but are not whitelisted.
- Use `gen-state.mjs discovery [query]` to find untracked dependencies. Supports comma-separated multi-term queries and `--json` for structured output.
- Use `gen-state.mjs add [file] --task [id]` to add discovered files to the current task.
- Use `gen-state.mjs remove [file] --task [id]` to remove incorrect file references.

## 3. Task Completion

When finished with a task:

1. **Write all output files first** (Markdown, SQL, YAML, code).
2. Then run `node scripts/gen-state.mjs status --task [id] --set completed`.
3. Then run `node scripts/gen-state.mjs next` to get the next action.

## 4. Back-Propagation

If you find an error from an earlier step while working on the current task:

1. Run `node scripts/gen-state.mjs reentry --task [current_id] --target-step [earlier_step] --reason "[reason]"`.
2. This rewinds the pipeline. Run `next` to get the re-entry task.
3. After completing the re-entry, run `next` again — cascaded tasks will surface in dependency order.

## 5. Constraints

- **Never hand-edit `feature_manifest.json` directly.** All state changes go through `gen-state.mjs`.
- **Atomic updates only.** Finish writing the current output file before updating task status.
- **If a task needs information from a previous step**, that step's output artifact MUST be in the current task's `manifest_files`. If it's not, add it with `gen-state.mjs add`.
