# Feature Build Process (v3.1)

This document outlines the **Hybrid State Architecture** for building features from descriptions and design templates. It uses a central `feature_manifest.json` for state, a set of Markdown `analysis_*.md` files for knowledge, and the `gen-state.mjs` CLI for all state transitions.

---

## 0. The Golden Rules of Context Isolation

To ensure precision and prevent context bloat, every agent session MUST follow these rules:

1.  **Rule 0: State Resilience**: Every turn MUST begin by running `node scripts/gen-state.mjs sync --json`. Parse the JSON output.
    *   If `status` is `"ok"`: proceed.
    *   If `status` is `"drift"`: run `node scripts/gen-state.mjs sync --fix`, then re-run `sync --json` to confirm.
    *   If any files are `"missing"`: HALT and request user guidance.
2.  **Rule 1: Strict Whitelist**: You are ONLY permitted to read files listed in the `manifest_files` array for the current active task OR those in the `config.global_whitelist`. You may use `node scripts/gen-state.mjs peek [file]` for a restricted "Peeking" exception to determine if a file belongs in a future whitelist.
3.  **Rule 2: Atomic Updates**: Finish the current file write (Markdown) before updating the JSON manifest status via `node scripts/gen-state.mjs status --task [id] --set [status]`.
4.  **Rule 3: Auto-Piped Context**: Core pipeline inputs and outputs are auto-piped into the next step's whitelist by the `gen-state.mjs next` command. The CLI `add` command must be reserved strictly for external files discovered during the process.
5.  **Rule 4: Anchor on the Prompt**: The agent MUST adopt the isolation prompt found in `isolation_prompt.md` (referenced by `config.isolation_prompt` in the manifest) as its primary operating mode.
6.  **Rule 5: Lean Discovery**: If you suspect a dependency exists but is not whitelisted, use `scripts/gen-state.mjs discovery [query]`. You MUST NOT read content until it is added to a `[RE-ENTRY]` task if it requires significant modification or long-form reading.
7.  **Rule 6: Tooling-Driven Transitions**: All task status changes MUST go through `gen-state.mjs status`. All step transitions are handled by `gen-state.mjs next`. HITL validation uses `gen-state.mjs validate`. Never hand-edit the manifest JSON directly.

---

## 1. Input Intake & Bootstrapping
Initializes the feature ecosystem.

*   **Inputs**: [`feature_description.md`, `web/TEMPLATE_GUIDE.md`, `mobile/TEMPLATE_GUIDE.md`]
*   **Action**: 
    1.  Copy `feature_manifest_template.json` to `feature_manifest.json`.
    2.  Validate presence of all required artifacts.
    3.  Populate `steps[0].tasks` with initial validation findings.
*   **Output**: `feature_manifest.json` (initialized).

## 2. Discovery & Dependency Mapping
Identifies hidden dependencies before deep analysis.

*   **Inputs**: [`feature_description.md`]
*   **Action**: 
    1.  Run `node scripts/gen-state.mjs discovery "term1,term2,term3" --json` searching for key terms from the description.
    2.  Parse the JSON output to identify existing types, services, or constants that will be impacted.
    3.  Add discovered files to the manifest using `node scripts/gen-state.mjs add [file] --task [id]`.
*   **Output**: Richer `manifest_files` in the manifest.

## 3. Compatibility & Compliance Audit
Ensures technical feasibility within the tech stack.

*   **Inputs**: [`feature_description.md`, `web/TEMPLATE_GUIDE.md`]
*   **Action**: 
    1.  Verify requirements against framework standards and API conventions.
    2.  Log compliance results in `analysis_summary.md` or inline task notes.
*   **Output**: Updated task status with compliance findings.

## 4. Data Entity Extraction (The "Nouns")
Identifies data objects and their properties.

*   **Inputs**: [`feature_description.md`]
*   **Action**: 
    1.  Extract every data field and relationship.
    2.  Write to `analysis_data_dictionary.md`.
*   **Output**: `analysis_data_dictionary.md`.
*   **Step Outputs**: `["analysis_data_dictionary.md"]`

## 5. Logic & Validation Rules (The "Constraints")
Identifies the rules governing data handling.

*   **Inputs**: [`feature_description.md`, `analysis_data_dictionary.md`]
*   **Action**: 
    1.  Group rules by entities from Step 4.
    2.  **Deep Linking**: For every rule, provide a line-number anchor reference to `analysis_validation_logic.md`.
    3.  Check for **Back-Propagation** if attributes are missing.
*   **Output**: `analysis_validation_logic.md`.
*   **Step Outputs**: `["analysis_validation_logic.md"]`

## 6. Workflow Sequencing (The "Verbs")
Maps how data moves and how the user interacts.

*   **Inputs**: [`feature_description.md`, `analysis_data_dictionary.md`, `analysis_validation_logic.md`]
*   **Action**: 
    1.  Define trigger → process → result blocks.
    2.  Link workflows to entities from the data dictionary.
*   **Output**: `analysis_user_workflows.md`.
*   **Step Outputs**: `["analysis_user_workflows.md"]`

## 7. Analysis Validation (HITL)
Mandatory validation gate before technical design.

*   **Inputs**: [`analysis_data_dictionary.md`, `analysis_validation_logic.md`, `analysis_user_workflows.md`]
*   **Action**: 
    1.  Generate `analysis_summary.md`.
    2.  The `next` command will block with `"HITL gate: awaiting user validation"`.
    3.  User reviews the analysis artifacts, then runs `node scripts/gen-state.mjs validate --step 7`.
    4.  Run `next` again to proceed.
*   **Output**: `analysis_summary.md`, User-approved state.
*   **Step Outputs**: `["analysis_summary.md"]`

## 8. Technical Design & Handover
Bridging analysis to implementation. Template guides are accessible via `global_whitelist` (`templates/**/*.md`).

*   **Inputs**: [`analysis_summary.md`]
*   **Action**: 
    1.  Draft `design_decision_log.md` detailing architectural choices.
    2.  Identify potential "implementation blockers" and flag as `RE-ENTRY` if found.
*   **Output**: `design_decision_log.md`.
*   **Step Outputs**: `["design_decision_log.md"]`

## 9. Schema Build
Translates design into technical database schema.

*   **Inputs**: [`design_decision_log.md`]
*   **Action**: 
    1.  Generate Database Schema (SQL/NoSQL).
*   **Output**: `design_database_schema.sql`
*   **Step Outputs**: `["design_database_schema.sql"]`

## 10. Schema Validation
Purely technical validation of the schema without domain knowledge.

*   **Inputs**: [`design_database_schema.sql`]
*   **Action**: 
    1.  Validate schema syntax, relations, and normal forms.
*   **Output**: `schema_validation_report.md`, bug fixes.
*   **Step Outputs**: `["schema_validation_report.md"]`

## 11. API Build
Builds API contracts and backend code based on schema and templates. Template guides are accessible via `global_whitelist`.

*   **Inputs**: [`design_database_schema.sql`, `templates/api_guide.md`]
*   **Action**: 
    1.  Define API Contracts (OpenAPI/Swagger).
    2.  Generate backend entities and services.
*   **Output**: `design_api_spec.yaml`, backend source code.
*   **Step Outputs**: `["design_api_spec.yaml"]`

## 12. API Validation
Purely technical validation of the constructed API without domain knowledge.

*   **Inputs**: [`design_api_spec.yaml`, backend source code]
*   **Action**: 
    1.  Validate API routing, input/output typing, and HTTP conformance.
*   **Output**: `api_validation_report.md`, bug fixes.
*   **Step Outputs**: `["api_validation_report.md"]`

## 13. UI Component Build
Builds stateless UI components based on descriptions and templates. Template guides are accessible via `global_whitelist`.

*   **Inputs**: [`feature_description.md`, input HTMLs, `templates/ui_guide.md`]
*   **Action**: 
    1.  Generate standalone UI components and styles.
*   **Output**: Frontend component source code in `src/components/`.

## 14. UI Component Validation
Technical validation of isolated UI components.

*   **Inputs**: [Frontend component source code]
*   **Action**: 
    1.  Generate and run unit tests for components.
*   **Output**: `ui_component_test_report.md`, bug fixes.
*   **Step Outputs**: `["ui_component_test_report.md"]`

## 15. Web Page Build
Assembles web pages using UI components and API specifications. Template guides are accessible via `global_whitelist`.

*   **Inputs**: [`design_api_spec.yaml`, Frontend component source code, `templates/web_guide.md`]
*   **Action**: 
    1.  Generate page layouts, routing, and integrate frontend state with API.
*   **Output**: Frontend page source code in `src/pages/`.

## 16. Web Page Validation
Integration testing and end-to-end validation of the web page.

*   **Inputs**: [Frontend page source code, `analysis_user_workflows.md`, `analysis_validation_logic.md`]
*   **Action**: 
    1.  Run integration and browser-based e2e tests.
*   **Output**: `integration_test_report.md`, bug fixes.
*   **Step Outputs**: `["integration_test_report.md"]`

---

## Operational Procedures

### A. Back-Propagation & Auto Re-entry
If an agent in Step $N$ finds an error in Step $M$ (where $M < N$):

1.  **Execute**: Run `node scripts/gen-state.mjs reentry --task [current_id] --target-step [M] --reason "[reason]"`.
2.  **Automatic Cascade**: The script will:
    *   Mark the source task as `re_entry`.
    *   Create a new `[RE-ENTRY]` task in step $M$.
    *   Walk all steps between $M+1$ and $N$, marking any task whose `manifest_files` reference step $M$'s `outputs` as `stale` and `re_entry`.
    *   Register conflicts for all affected tasks.
    *   **Rewind `current_step_id`** to step $M$ so `next` surfaces the re-entry task.
3.  **Resume**: Run `node scripts/gen-state.mjs next` to get the re-entry task.
4.  **After Re-entry Completes**: Run `next` again — it will surface each cascaded task in dependency order. The pipeline auto-advances forward as re-entry tasks are completed.

### B. Conflict Management
1.  **Detection**: Conflicts are automatically registered by the `reentry` command (including cascades).
2.  **Schema**: `{ "task_id": "current_id", "reason": "why blocked", "blocked_by": "upstream_id" }`.
3.  **Resolution**: The `next` command surfaces blocked tasks in order of **lowest Step Number** (upstream first). Resolve by completing the `blocked_by` task, then run `next` again.

### C. Status Reference
*   **Files**: 
    *   `pending`: File path identified but content not used.
    *   `synced`: File content read and indexed in the current turn.
    *   `stale`: File exists but content changed externally since last sync. Run `sync --fix` to resolve.
    *   `missing`: File does not exist on disk. HALT and request guidance.
*   **Tasks**: 
    *   `pending`: Ready to start.
    *   `in_progress`: Active session.
    *   `completed`: Outputs generated and metadata synced.
    *   `re_entry`: Blocked by upstream requirement. See conflicts array.

### D. CLI Reference
All state transitions go through `gen-state.mjs`. Never edit `feature_manifest.json` directly.

| Command | Purpose |
|---|---|
| `sync [--fix] [--verbose] [--json]` | Read-only audit of file checksums. `--fix` resolves stale and populates first-time checksums. Exits 0 if ok, 1 if drift, 2 if manifest missing. |
| `next [--dry-run]` | Evaluate state and output the next action as JSON. Auto-advances steps. Enforces HITL gates and output file existence. |
| `status --task [id] --set [status]` | Set a task's status (pending, in_progress, completed, re_entry). |
| `validate --step [id]` | Set `validated=true` on a HITL step (e.g. step 7). |
| `reentry --task [id] --target-step [n] --reason "[reason]"` | Trigger re-entry with cascading invalidation. Rewinds `current_step_id`. |
| `peek [file]` | Read first 50 lines of a file (safe exploration). |
| `discovery [query] [--json] [--include ext1,ext2]` | Search for untracked files. Supports comma-separated multi-term queries. |
| `add [file] --task [id]` | Add a file to a task's manifest_files. |
| `remove [file] --task [id]` | Remove a file from a task's manifest_files. |
