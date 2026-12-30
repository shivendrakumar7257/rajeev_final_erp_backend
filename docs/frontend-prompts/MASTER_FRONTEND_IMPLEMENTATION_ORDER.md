# Master Frontend Implementation Order

**Stack**: React + Vite + TypeScript + Tailwind CSS + Shadcn UI + Lucide React + React Router DOM + TanStack Query + Axios + React Hook Form + Zod + Zustand + Recharts + TanStack Table + FullCalendar + Socket.IO Client. (NO Next.js.)

**Auth Boundary**: ERP Staff Portal (`erp.drrajeevclinic.com`) and Patient Portal (`drrajeevclinic.com/patient/*`) MUST use separate Axios instances, token stores, and refresh cookies.

1. `01_project_setup_and_design_system.md`
2. `02_common_staff_login.md`
3. `03_dynamic_sidebar_and_permissions.md`
4. `04_super_admin_dashboard.md`
5. `05_organization_and_branch.md`
6. `06_admin_management.md`
7. `07_module_permissions.md`
8. `08_employee_management.md`
9. `09_employee_self_service.md`
10. `10_hrms_management.md`
11. `11_attendance_and_leave.md`
12. `12_payroll_and_salary.md`
13. `13_doctor_management.md`
14. `14_patient_management.md`
15. `15_receptionist_management.md`
16. `16_appointment_and_queue.md`
17. `17_billing_and_payments.md`
18. `18_communication_management.md`
19. `19_laboratory_management.md`
20. `20_patient_portal.md`
