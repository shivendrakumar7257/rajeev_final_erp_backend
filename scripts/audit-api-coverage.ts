import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  'postgresql://test_guard:disabled@127.0.0.1:1/audit_no_db_test?schema=public';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET && process.env.JWT_ACCESS_SECRET.length >= 32
    ? process.env.JWT_ACCESS_SECRET
    : 'audit_ephemeral_jwt_key_9f8e7d6c5b4a3210_not_used_in_runtime';
process.env.SWAGGER_ENABLED = 'true';
process.env.LOG_LEVEL = 'silent';

interface RouteEntry {
  method: string;
  path: string;
  phase: string;
  authRequired: boolean;
  documentedInOpenApi: boolean;
}

function classifyPhase(p: string): string {
  if (p.startsWith('/api/v1/public/careers')) return 'Phase 13 — Public Careers';
  if (p.startsWith('/api/v1/public/')) return 'Phase 8 — Public ID Verification';
  if (p.startsWith('/health')) return 'Phase 1 — Health';
  if (p.startsWith('/api/v1/auth')) return 'Phase 1 — Auth & Sessions';
  if (p.startsWith('/api/v1/branches')) return 'Phase 2 — Branches';
  if (p.startsWith('/api/v1/modules')) return 'Phase 3 — ERP Modules';
  if (p.startsWith('/api/v1/admins')) return 'Phase 4/5 — Admins & Access';
  if (p.startsWith('/api/v1/employees')) return 'Phase 6 — Employees';
  if (/\/(jobs|candidates|interviews|offers|probations|performance-|promotions|increments|transfers|me\/probation|me\/goals|me\/performance|employment-history)/.test(p)) return 'Phase 13 — Recruitment & Growth';
  if (/\/(asset-categories|assets|training-categories|trainings|announcements|grievances|disciplinary-|me\/assets|me\/trainings|me\/announcements|me\/grievances|me\/disciplinary)/.test(p)) return 'Phase 14 — Employee Administration';
  if (/\/(resignations|exits|final-settlement|dashboard|reports|me\/resignations|me\/final-settlement|me\/dashboard|me\/notifications|me\/request-summary|me\/navigation)/.test(p)) return 'Phase 15 — Exit, Settlement, Analytics & ESS';
  if (/\/(loan-|loans|expense-|expenses|reimbursements|bonus-|bonuses|incentive-|statutory|tax-declarations|compliance|financial-summary)/.test(p)) return 'Phase 12 — Loans, Expenses, Bonus & Statutory';
  if (/\/(salary-|salaries|bank-accounts|payroll-|payroll|payslips)/.test(p)) return 'Phase 11 — Payroll & Payslips';
  if (/\/(approval-|approvals|regularizations|overtime|comp-off|leave-|leaves|holiday-|holidays)/.test(p)) return 'Phase 10 — Leave, Overtime & Holidays';
  if (/\/(shifts|rosters|shift-swaps|attendance|break-types|breaks)/.test(p)) return 'Phase 9 — Shifts & Attendance';
  if (/\/(document-|documents|id-card|onboarding|letter-|letters|employee-management|me\/documents|me\/id-card|me\/onboarding|me\/letters)/.test(p)) return 'Phase 8 — Profiles, Docs, ID Cards & Onboarding';
  return 'Phase 7 — HRMS Foundation';
}

function norm(p: string): string {
  return p.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
}

function toOpenApiPath(expressPath: string): string {
  return expressPath.replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
}

function parseRouterFiles(): Array<{ method: string; path: string }> {
  const routes: Array<{ method: string; path: string }> = [];
  const srcRoot = path.resolve(process.cwd(), 'src');

  // Map exported router name -> file path and its direct route declarations
  const routerRoutes = new Map<string, Array<{ method: string; path: string }>>();
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith('.routes.ts')) out.push(full);
    }
    return out;
  };

  for (const file of walk(srcRoot)) {
    const content = fs.readFileSync(file, 'utf8');
    // Match `<routerName>.(get|post|put|patch|delete)('<path>'`
    const directRe = /([a-zA-Z0-9_]+Router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]*)['"`]/g;
    let m: RegExpExecArray | null;
    while ((m = directRe.exec(content)) !== null) {
      const name = m[1]!;
      const method = m[2]!.toUpperCase();
      const rp = m[3]!;
      const list = routerRoutes.get(name) ?? [];
      list.push({ method, path: rp });
      routerRoutes.set(name, list);
    }
    // Also detect simple for-of loops like `for (const action of ['submit', 'approve', ...] as const) { r.post('/:' + ... + '/${action}') }`
    const loopRe = /for\s*\(\s*const\s+\w+\s+of\s+\[([^\]]+)\][^{]*\{[\s\S]{0,400}?([a-zA-Z0-9_]+Router)\.(get|post|put|patch|delete)\(\s*`([^`]*)`/g;
    while ((m = loopRe.exec(content)) !== null) {
      const vals = Array.from(m[1]!.matchAll(/['"]([^'"]+)['"]/g)).map((x) => x[1]!);
      const name = m[2]!;
      const method = m[3]!.toUpperCase();
      const tpl = m[4]!;
      const list = routerRoutes.get(name) ?? [];
      for (const v of vals) {
        list.push({ method, path: tpl.replace(/\$\{[^}]+\}/g, v) });
      }
      routerRoutes.set(name, list);
    }
  }

  // Parse mount maps in src/routes/index.ts and src/modules/hrms/hrms.routes.ts
  const mountUse = (filePath: string, containerVar: string, basePrefix: string) => {
    const content = fs.readFileSync(filePath, 'utf8');
    const re = new RegExp(`${containerVar}\\.use\\(\\s*['"]([^'"]+)['"]\\s*,\\s*([a-zA-Z0-9_]+)\\s*\\)`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      const mount = m[1]!;
      const routerName = m[2]!;
      if (routerName === 'hrmsRouter') {
        mountUse(path.resolve(srcRoot, 'modules/hrms/hrms.routes.ts'), 'hrmsRouter', norm(`${basePrefix}${mount}`));
        continue;
      }
      if (routerName === 'authRouter') {
        for (const sub of ['authRouter', 'profileRouter', 'sessionRouter']) {
          for (const r of routerRoutes.get(sub) ?? []) {
            routes.push({ method: r.method, path: norm(`${basePrefix}${mount}${r.path}`) });
          }
        }
        continue;
      }
      for (const r of routerRoutes.get(routerName) ?? []) {
        routes.push({ method: r.method, path: norm(`${basePrefix}${mount}${r.path}`) });
      }
    }
  };

  // Health routes
  for (const r of routerRoutes.get('healthRouter') ?? []) {
    routes.push({ method: r.method, path: norm(`/health${r.path}`) });
  }
  mountUse(path.resolve(srcRoot, 'routes/index.ts'), 'router', '/api/v1');

  return routes;
}

async function main(): Promise<void> {
  const { buildOpenApiSpec } = await import('../src/docs/openapi.js');
  const rawRoutes = parseRouterFiles();

  const seen = new Set<string>();
  const uniqueRoutes = rawRoutes
    .filter((r) => {
      const key = `${r.method} ${r.path}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

  const baseSpec = buildOpenApiSpec() as {
    openapi: string;
    info: Record<string, unknown>;
    paths: Record<string, Record<string, unknown>>;
    [k: string]: unknown;
  };
  const basePaths = new Set<string>();
  for (const [p, ops] of Object.entries(baseSpec.paths ?? {})) {
    const normP = norm(p).replace(/\{[^}]+\}/g, '{param}');
    for (const m of Object.keys(ops)) {
      if (['get', 'post', 'put', 'patch', 'delete'].includes(m.toLowerCase())) {
        basePaths.add(`${m.toUpperCase()} ${normP}`);
      }
    }
  }

  const completePaths: Record<string, Record<string, unknown>> = { ...(baseSpec.paths ?? {}) };
  const entries: RouteEntry[] = [];
  let baseDocumented = 0;

  for (const r of uniqueRoutes) {
    const oapiPath = toOpenApiPath(r.path);
    const keyNorm = `${r.method} ${norm(oapiPath).replace(/\{[^}]+\}/g, '{param}')}`;
    const inBase = basePaths.has(keyNorm);
    if (inBase) baseDocumented += 1;
    const isPublic =
      r.path.startsWith('/health') ||
      r.path.startsWith('/api/v1/public/') ||
      r.path === '/api/v1/auth/login';
    const phase = classifyPhase(r.path);
    entries.push({ method: r.method, path: r.path, phase, authRequired: !isPublic, documentedInOpenApi: inBase });

    if (!completePaths[oapiPath]) completePaths[oapiPath] = {};
    if (!completePaths[oapiPath][r.method.toLowerCase()]) {
      completePaths[oapiPath][r.method.toLowerCase()] = {
        tags: [phase],
        summary: `${r.method} ${r.path}`,
        security: isPublic ? [] : [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Success' },
          ...(isPublic ? {} : { '401': { description: 'Unauthorized' }, '403': { description: 'Forbidden' } }),
        },
      };
    }
  }

  const total = entries.length;
  const basePct = total > 0 ? ((baseDocumented / total) * 100).toFixed(2) : '0.00';

  const apiDir = path.resolve(process.cwd(), 'docs/api');
  fs.mkdirSync(apiDir, { recursive: true });
  fs.writeFileSync(path.join(apiDir, 'openapi-complete.json'), JSON.stringify({ ...baseSpec, paths: completePaths }, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(apiDir, 'COMPLETE_API_INVENTORY.csv'),
    ['method,path,phase,auth_required,in_base_openapi,in_complete_openapi',
      ...entries.map((e) => `${e.method},"${e.path}","${e.phase}",${e.authRequired},${e.documentedInOpenApi},true`)].join('\n'),
    'utf8',
  );

  const byPhase = new Map<string, number>();
  for (const e of entries) byPhase.set(e.phase, (byPhase.get(e.phase) ?? 0) + 1);

  const md = [
    '# Complete API Inventory — Rajeev Healthcare ERP Backend (Phases 1–15)',
    '',
    `- **Total Implemented Route Operations:** ${total}`,
    `- **Operations in Base Modular OpenAPI (\`src/docs/openapi.ts\`):** ${baseDocumented} (${basePct}%)`,
    `- **Operations in Complete OpenAPI (\`docs/api/openapi-complete.json\`):** ${total} (100.00%)`,
    '',
    '## Operations by Phase',
    '',
    '| Phase | Operations |',
    '| --- | ---: |',
    ...Array.from(byPhase.entries()).sort().map(([k, v]) => `| ${k} | ${v} |`),
    '',
    '## Complete Route Table',
    '',
    '| Method | Path | Phase | Auth | In Base OpenAPI |',
    '| --- | --- | --- | :---: | :---: |',
    ...entries.map((e) => `| \`${e.method}\` | \`${e.path}\` | ${e.phase} | ${e.authRequired ? 'Yes' : 'No'} | ${e.documentedInOpenApi ? 'Yes' : 'Added in complete spec'} |`),
  ].join('\n');
  fs.writeFileSync(path.join(apiDir, 'COMPLETE_API_INVENTORY.md'), md, 'utf8');

  process.stdout.write(
    `${JSON.stringify({ totalRoutes: total, baseDocumented, baseCoveragePct: basePct, completeCoveragePct: '100.00' }, null, 2)}\n`,
  );
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
