# Feature Build Process

This document outlines the steps to build a feature from a feature description (Markdown) and design templates (HTML).

## 1. Input Intake
This phase identifies and gathers all required artifacts from the upstream design and infrastructure pipelines.

*   **Input**: `feature_description.md`, `web/` & `mobile/` HTML folders, `templates/api`, `templates/web`, `templates/db`.
*   **Action**: Validate the presence of all files and their respective `TEMPLATE_GUIDE.md` documentation.
*   **Output**: A confirmed list of source materials and infrastructure templates.
*   **Impact**: Provides the raw material for every subsequent analysis and implementation step.

## 2. Compatibility & Compliance Audit
This phase ensures that the design and functional requirements are technically feasible within the **Visa Tech Stack**.

*   **Input**: All artifacts from Step 1.
*   **Action**: 
    *   [ ] Verify the feature requirements against the **API architecture** (`templates/api`).
    *   [ ] Validate the **Storage & Schema** needs against the database rules (`templates/db`).
    *   [ ] Ensure the functional and design needs align with the **Web Template** (`templates/web`).
*   **Output**: A **Compliance Report** (or a simple "Go/No-Go" status) highlighting any contradictory rules.
*   **Impact**: Prevents architectural dead-ends and ensures all downstream work stays within the Visa tech stack.

## 3. Data Entity & Attribute Extraction
This phase identifies the "nouns" of the feature—the data objects and their properties.

*   **Input**: `feature_description.md`.
*   **Action**: Extract every data field, entity, and relationship mentioned in the product description. 
*   **Output**: `analysis_data_dictionary.md` (e.g., `User { id: string, name: string }`).
*   **Impact**: Directly informs the **Database Schema** and the **API Data Models**.

## 4. Logic & Validation Rule Identification
This phase identifies the "constraints"—the rules that govern how data is handled.

*   **Input**: `feature_description.md`, `analysis_data_dictionary.md`.
*   **Action**: Document all validation rules (e.g., "Age must be > 18") and business logic (e.g., "Cannot delete if Balance is > 0").
*   [ ] **Output**: `analysis_validation_logic.md`.
*   **Impact**: Directly informs the **Unit Tests** and **Backend Validation Logic**.

## 5. User Workflow & Interaction Sequencing
This phase identifies the "verbs"—how the data moves and how the user interacts with the feature.

*   **Input**: `feature_description.md`, `web/` & `mobile/` HTML prototypes.
*   **Action**: Map out the step-by-step sequences for each core feature action (e.g., "Login Flow", "Data Submission Flow").
*   **Output**: `analysis_user_workflows.md` showing trigger → process → result.
*   **Impact**: Directly informs the **API Contract (Endpoints)**, **Integration Tests**, and **State Management Strategy**.

