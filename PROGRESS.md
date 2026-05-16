# Wholesale Accounting — Project Progress

## Build Status
- `npm run build` — zero TypeScript errors, clean Vite build ✓ (2026-05-13)
- `tsc --noEmit` — zero errors ✓
- All routes lazy-loaded with React.lazy + Suspense ✓

---

## Completed

### Core Infrastructure
- Supabase auth with role-based access (admin, accountant, auditor, accounting_assistant, operations_manager, wholesale_manager, cashier, pos_attendant)
- ProtectedRoute, PendingPage, SuspendedPage flows
- AppLayout with Sidebar, dark mode toggle in profile
- Error boundaries, Spinner, Pagination, StatCard, Badge, ConfirmModal UI components
- `downloadCSV` utility used across all export buttons

### Database / Migrations
- All migrations applied to remote (wjorapjfijomjcpytnba)
- Migration 020: recreated `v_invoice_aging` (removed paid/written_off exclusion), added RLS for cashier + pos_attendant on daily_collections / due_collections / cashbook_entries
- Migration 021: `20260513043833_soft_delete_audit.sql` — soft delete columns (`deleted_at`, `deleted_by`) on `daily_collections` and `due_collections`; updated RLS SELECT policies to filter deleted rows; UPDATE policies for AA/WM own rows + accountant/admin any row
  - **⚠️ PENDING APPLY** — needs `supabase db push` with valid access token, OR run SQL in Supabase dashboard SQL editor
- Generated types: `src/types/database.ts` — covers all tables, views, RPCs; manually updated for `deleted_at`/`deleted_by` columns

### Pages Built
| Page | Route | Status |
|------|-------|--------|
| Dashboard (role-based) | / | ✓ |
| WM Dashboard | / (wholesale_manager) | ✓ dark mode |
| OM Dashboard | / (operations_manager) | ✓ dark mode |
| AA Dashboard | / (accounting_assistant) | ✓ |
| Accountant Dashboard | / (accountant/auditor) | ✓ dark mode |
| Admin Dashboard | / (admin/ceo) | ✓ |
| Cashier Dashboard | / (cashier) | ✓ dark mode |
| POS Dashboard | / (pos_attendant) | ✓ dark mode |
| Forex | /forex | ✓ |
| Collections | /collections/daily, /collections/due | ✓ + CSV export + Edit/Delete |
| Accounts | /accounts | ✓ dark mode |
| Transfers | /transfers | ✓ |
| Receivables | /receivables | ✓ + CSV export |
| Payables | /payables | ✓ + CSV export |
| Expenses | /expenses | ✓ + CSV export + Reject flow |
| Payroll | /payroll | ✓ + CSV export (runs tab) |
| Assets | /assets | ✓ |
| Cashbook | /cashbook | ✓ |
| Custody | /custody | ✓ |
| SSP Exchange | /ssp-exchange | ✓ |
| Invoices & Due Collections | /invoices | ✓ + CSV export |
| Invoice Aging Report | /reports/invoice-aging | ✓ dark mode |
| Balance Sheet | /reports/balance-sheet | ✓ dark mode |
| Trial Balance | /reports/trial-balance | ✓ dark mode |
| P&L / Income Statement | /reports/profit-and-loss | ✓ dark mode |
| Cash Flow | /reports/cash-flow | ✓ dark mode |
| Bank Reconciliation | /reports/bank-reconciliation | ✓ dark mode |
| Journal Entries | /reports/journal-entries | ✓ dark mode |
| Discrepancy Report | /reports/discrepancy | ✓ |
| Reconciliation | /reports/reconciliation | ✓ |
| Chart of Accounts | /settings/accounts | ✓ |
| Settings | /settings | ✓ |
| Profile | /profile | ✓ dark mode |
| Admin Users | /admin/users | ✓ + Create User |
| Audit Log | /admin/audit-log | ✓ (admin only) |
| Manual Journal | /reports/manual-journal | ✓ |

### Modals
- AddCustomerModal, AddInvoiceModal, EditInvoiceModal, CSVImportModal
- RecordPaymentModal (invoice allocation)
- CustomerStatementModal — dark mode
- NewDailyCollectionModal, NewDueCollectionModal — supports `initialData` for edit
- NewExpenseModal, RunPayrollModal, NewEmployeeModal
- Modal base component — dark mode ✓
- ConfirmModal — dark mode ✓

### Features
- Expense reject flow with reason modal
- Signed URL for receipts (3600s expiry)
- Custody submission and confirmation
- SSP/USD exchange recording
- Invoice payment allocation (apply_invoice_payment RPC)
- ERP CSV import (import_erp_invoices RPC)
- Invoice void (write-off)
- **Edit/Delete with Audit Trail** on daily_collections and due_collections
  - Soft delete (deleted_at/deleted_by) — migration file ready (needs DB push)
  - Audit log written on every edit/delete via `src/lib/auditLog.ts`
  - AA/WM can edit/delete own records; accountant/admin can edit any
- **Admin Create User** (`/admin/users`)
  - "+ Create User" button → CreateUserModal (full name, email, password w/ show/hide, role, department)
  - Supabase Edge Function: `supabase/functions/admin-create-user/index.ts`
  - Validates caller has `app_role = 'admin'` via JWT; calls `auth.admin.createUser()` with `email_confirm: true`
  - Inserts profile row with `status = 'active'`; invalidates users query on success
- **Universal Audit Logging** (`/admin/audit-log`)
  - Migration `20260513062713_universal_audit.sql`: `fn_audit_trigger()` SECURITY DEFINER, attached to 23 tables
  - `ip_address text` added to `audit_log`
  - AuditLogPage: timestamp/user/table/action/record ID, click-to-expand JSON diff (old vs new), filters, CSV export, 50/page pagination
  - Sidebar "Audit Log" link under Administration (admin only)
- **Admin Full System Rights — Soft Delete**
  - Migration `20260513062716_admin_soft_delete.sql`: `deleted_at`/`deleted_by` on 8 tables: expenses, receivables, payables, employees, assets, invoices, cashbook_entries, invoice_payments
  - Edit+Delete (admin only) wired on: ExpensesPage, ReceivablesPage, PayablesPage, AssetsPage, PayrollPage (employees), CashbookPage, InvoicesPage (invoices + payments)
  - All mutations filter `.is('deleted_at', null)` and log via `writeAuditLog()`
- **Manual Journal Entries** (`/reports/manual-journal`)
  - Migration adds `memo text`, `period_month text` to `journal_entries`; fixes `source_type` CHECK constraint
  - `post_manual_journal` SECURITY DEFINER RPC for atomic multi-table insert with balance validation
  - Dynamic line form: account select (grouped by type), description, currency, debit/credit
  - Running totals, balance indicator, history section with expand-to-see-lines
  - P&L page banner: "This period includes X manual journal entries" when `manualCount > 0`
  - Sidebar "Manual Journal" link under Reports (accountant/admin)
- **Dark Mode** — fully functional
  - Zustand store (`useDarkModeStore`) as single source of truth
  - Flash prevention inline script in index.html
  - AppLayout and main element have dark:bg-gray-950
  - ProfilePage and TopBar share same Zustand state (no sync issues)
- **Sidebar Collapse**
  - Collapse toggle button (desktop only) at bottom of sidebar
  - Collapsed: 64px icons only; expanded: 224px icons + labels
  - Persisted in localStorage key `sidebar-collapsed`
  - Smooth 200ms transition animation
- **Xero-style Frontend Redesign (partial)**
  - CSS variables in index.css for colors + shadows
  - StatCard redesign — colored left accent bar, bold values
  - Badge redesign — ring-based soft colors, dark mode
  - Modal/ConfirmModal — backdrop blur, dark mode, rounded footer
  - Pagination — dark mode, improved spacing
  - Sidebar — collapse support, clean design
  - TopBar — clean border, improved layout
  - ProfilePage — full dark mode on all cards + inputs

---

## Pending Issues — Fix Next Session

### 1. Apply DB Migrations
Three migration files need to be pushed to remote DB (wjorapjfijomjcpytnba):
- `20260513043833_soft_delete_audit.sql` — soft delete on `daily_collections`/`due_collections` + RLS
- `20260513062713_universal_audit.sql` — universal audit trigger (23 tables), `post_manual_journal` RPC, `memo`/`period_month` on `journal_entries`
- `20260513062716_admin_soft_delete.sql` — soft delete columns on 8 tables
- Deploy Edge Function: `supabase/functions/admin-create-user/index.ts` via `supabase functions deploy admin-create-user`

### 2. Remaining Dashboard Dark Mode
- AADashboard, AdminDashboard, CashierDashboard, POSDashboard cards still lack dark: classes
- Pattern: add `dark:bg-gray-800 dark:border-gray-700` to all card divs

### 3. Table Container Cards
- Most data tables render without a white card wrapper
- Xero-style: wrap tables in `bg-white dark:bg-gray-800 rounded-xl border` container
- Especially: CollectionsPage, ExpensesPage, ReceivablesPage, PayablesPage

---

## Known Minor Issues
- `index.js` bundle is 773kB (Vite warning) — eagerly-loaded core; lower-priority
- OMDashboard chart `CartesianGrid` stroke hardcoded to `#374151` — looks off in light mode
