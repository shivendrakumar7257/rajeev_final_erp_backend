# Phase 22 — Laboratory Role & Permission Matrix

| Capability | LAB_ADMIN | LAB_COORDINATOR | LAB_TECHNICIAN | AUTHORIZED_REVIEWER | PATHOLOGIST |
|---|---|---|---|---|---|
| Configuration / Staff / Catalogue / Pricing / Packages / Partners | RW | — | — | — | — |
| Orders (Create / Update / Cancel) | RW | RW | Update | Read | Read |
| Report Upload | RW | — | RW | — | — |
| Report Read | R | R | R | R | R |
| Report Review | — | — | — | RW | RW |
| **Report Approve (Signing)** | **NO (denied by default)** | **NO** | **NO** | **RW (requires `canSignReports`)** | **RW (requires `canSignReports`)** |
| Report Release | RW | — | — | RW | RW |
| Report Correct / Withdraw | — | — | — | RW | RW |
| Billing View / Collect | R / RW | R / RW | — | — | — |
| Dashboard / Export / Audit | R / RW / R | R / — / — | R / — / — | R / — / — | R / — / R |
