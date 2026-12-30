# Phase 22 — Laboratory Database Design

All tables added via strictly additive migration `20261230150000_phase22_23_lab_and_patient_portal`:
- `lab_code_counters`, `lab_order_number_counters`, `lab_report_number_counters`
- `lab_configurations` (org-unique, bound to `erp_modules`)
- `lab_staff_profiles` (1:1 with `employee_profiles`), `lab_staff_branch_assignments`
- `lab_permission_grants` (user/branch/capability `canRead`/`canWrite`/`isDeny`)
- `lab_categories`, `lab_tests`, `lab_test_branch_availability`, `lab_test_prices` (`Decimal(14,2)`)
- `lab_packages`, `lab_package_items`, `lab_package_branch_availability`
- `lab_external_partners`, `lab_external_partner_branches`, `lab_external_partner_services`
- `lab_orders` (unique `[orgId, orderNumber]`, `[orgId, idempotencyKey]`, `[orgId, investigationRequestId]`)
- `lab_order_items`, `lab_order_status_history`
- `lab_report_documents` (unique `[orgId, reportNumber, versionNumber]`, stores private `storage_key` only)
- `lab_report_access_logs` (staff + patient download/preview/withdraw audit)
