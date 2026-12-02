// Seed do Scala Ponto a partir do snapshot extraído (../export-registroponto/data).
// Idempotente: usa external_id para upsert. Não falha se faltar um arquivo.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pool, tx } from "../src/db.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DATA =
  process.env.SNAPSHOT_DIR ||
  join(here, "..", "..", "export-registroponto", "data");

const load = (name) => {
  const f = join(DATA, name + ".json");
  if (!existsSync(f)) {
    console.warn("skip (missing):", name);
    return [];
  }
  const j = JSON.parse(readFileSync(f, "utf8"));
  if (Array.isArray(j)) return j;
  if (Array.isArray(j.items)) return j.items;
  if (j.companies && Array.isArray(j.companies.items)) return j.companies.items;
  return [j];
};
const d = (v) => (v ? String(v).slice(0, 10) : null); // date
const ts = (v) => (v ? new Date(v).toISOString() : null);

const idmap = {
  department: {},
  role: {},
  workday: {},
  employee: {},
  group: {},
  holiday: {},
};

async function main() {
  const counts = {};

  // Company
  for (const c of load("company")) {
    const reg = c.companyRegister || {};
    const r = await pool.query(
      `INSERT INTO company(external_id,name,trade_name,document,email,active)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name,trade_name=EXCLUDED.trade_name,
         document=EXCLUDED.document,email=EXCLUDED.email,active=EXCLUDED.active RETURNING id`,
      [
        c.companyId,
        c.name,
        reg.tradeName || c.tradeName || null,
        c.document,
        c.email,
        c.isActive !== false,
      ],
    );
    counts.company = (counts.company || 0) + 1;
  }

  // Departments
  for (const x of load("departments")) {
    const r = await pool.query(
      `INSERT INTO department(external_id,name,active,created_at) VALUES($1,$2,$3,$4)
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name,active=EXCLUDED.active RETURNING id`,
      [
        x.departmentId,
        x.name,
        x.isActive !== false,
        ts(x.createdAt) || new Date(),
      ],
    );
    idmap.department[x.departmentId] = r.rows[0].id;
  }
  counts.departments = load("departments").length;

  // Roles
  for (const x of load("roles")) {
    await pool.query(
      `INSERT INTO role(external_id,name,active,created_at) VALUES($1,$2,$3,$4)
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name,active=EXCLUDED.active`,
      [x.roleId, x.name, x.isActive !== false, ts(x.createdAt) || new Date()],
    );
  }
  counts.roles = load("roles").length;

  // Workdays + periods
  for (const x of load("workdays")) {
    const r = await pool.query(
      `INSERT INTO workday(external_id,name,workday_type,active,created_at) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name,workday_type=EXCLUDED.workday_type,active=EXCLUDED.active RETURNING id`,
      [
        x.workdayId,
        x.name,
        x.workdayType || null,
        x.isActive !== false,
        ts(x.createdAt) || new Date(),
      ],
    );
    const wid = r.rows[0].id;
    idmap.workday[x.workdayId] = wid;
    await pool.query("DELETE FROM workday_period WHERE workday_id=$1", [wid]);
    for (const p of x.workedPeriods || []) {
      await pool.query(
        `INSERT INTO workday_period(workday_id,start_weekday,end_weekday,times) VALUES($1,$2,$3,$4)`,
        [
          wid,
          p.startWeekday || null,
          p.endWeekday || null,
          JSON.stringify(p.times || []),
        ],
      );
    }
  }
  counts.workdays = load("workdays").length;

  // Lookup external role/workday ids by name from employee detail (role has no id map; match by name)
  const roleByName = {};
  for (const r of (await pool.query("SELECT id,name FROM role")).rows)
    roleByName[r.name] = r.id;

  // Employees (detail has the full record)
  const emps = load("employees-detail");
  for (const e of emps) {
    const deptExt = e.department?.departmentId;
    const wdExt = e.workday?.workdayId;
    const r = await pool.query(
      `INSERT INTO employee(external_id,name,badge,email,document,pis,active,admission_date,activation_date,
          deactivation_date,scale,daily_hours,has_dsr,has_night_shift,has_comp_time,comp_time_start_date,
          department_id,role_id,workday_id,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,now())
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name,badge=EXCLUDED.badge,email=EXCLUDED.email,
          document=EXCLUDED.document,pis=EXCLUDED.pis,active=EXCLUDED.active,admission_date=EXCLUDED.admission_date,
          activation_date=EXCLUDED.activation_date,deactivation_date=EXCLUDED.deactivation_date,scale=EXCLUDED.scale,
          daily_hours=EXCLUDED.daily_hours,has_dsr=EXCLUDED.has_dsr,has_night_shift=EXCLUDED.has_night_shift,
          has_comp_time=EXCLUDED.has_comp_time,comp_time_start_date=EXCLUDED.comp_time_start_date,
          department_id=EXCLUDED.department_id,role_id=EXCLUDED.role_id,workday_id=EXCLUDED.workday_id
       RETURNING id`,
      [
        e.employeeId,
        e.name,
        e.badge || null,
        e.email || null,
        e.document || null,
        e.pis || null,
        e.isActive !== false,
        d(e.admissionDate),
        d(e.activationDate),
        d(e.deactivationDate),
        e.scale || null,
        e.dailyHours || null,
        !!e.hasDSR,
        !!e.hasNightShift,
        !!e.hasCompensationTime,
        d(e.compTimeStartDate),
        deptExt ? idmap.department[deptExt] || null : null,
        e.role?.name ? roleByName[e.role.name] || null : null,
        wdExt ? idmap.workday[wdExt] || null : null,
      ],
    );
    idmap.employee[e.employeeId] = r.rows[0].id;
  }
  // also map employees from the list (badge/options) in case detail missed some
  for (const e of load("employees"))
    if (!idmap.employee[e.employeeId]) {
      const r = await pool.query(
        `INSERT INTO employee(external_id,name,email,active,admission_date,department_id,created_at)
       VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
        [
          e.employeeId,
          e.name,
          e.email || null,
          e.isActive !== false,
          d(e.admissionDate),
          e.department?.departmentId
            ? idmap.department[e.department.departmentId] || null
            : null,
        ],
      );
      idmap.employee[e.employeeId] = r.rows[0].id;
    }
  counts.employees = Object.keys(idmap.employee).length;

  // Permission groups + users
  for (const g of load("user-permission-groups")) {
    const r = await pool.query(
      `INSERT INTO permission_group(external_id,name,active,created_at) VALUES($1,$2,$3,$4)
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
      [
        g.userPermissionGroupId,
        g.name,
        g.isActive !== false,
        ts(g.createdAt) || new Date(),
      ],
    );
    idmap.group[g.userPermissionGroupId] = r.rows[0].id;
  }
  for (const u of load("users")) {
    await pool.query(
      `INSERT INTO app_user(external_id,name,permission_group_id,has_general_permission,active,created_at)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name,permission_group_id=EXCLUDED.permission_group_id,
         has_general_permission=EXCLUDED.has_general_permission,active=EXCLUDED.active`,
      [
        u.userId,
        u.name,
        u.userPermissionGroup?.userPermissionGroupId
          ? idmap.group[u.userPermissionGroup.userPermissionGroupId] || null
          : null,
        !!u.hasGeneralPermission,
        u.isActive !== false,
        ts(u.createdAt) || new Date(),
      ],
    );
  }
  counts.users = load("users").length;

  // comp-time policy
  for (const p of load("comp-time-policies")) {
    await pool.query(
      `INSERT INTO comp_time_policy(external_id,name,end_date,active,created_at) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(external_id) DO UPDATE SET name=EXCLUDED.name,end_date=EXCLUDED.end_date,active=EXCLUDED.active`,
      [
        p.compTimePolicyId,
        p.name,
        d(p.endDate),
        p.isActive !== false,
        ts(p.createdAt) || new Date(),
      ],
    );
  }

  // Holidays
  for (const h of load("holidays")) {
    const r = await pool.query(
      `INSERT INTO holiday(external_id,description,date,for_all_employees,active,created_at)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(external_id) DO UPDATE SET description=EXCLUDED.description,
         date=EXCLUDED.date,for_all_employees=EXCLUDED.for_all_employees,active=EXCLUDED.active RETURNING id`,
      [
        h.holidayId,
        h.description,
        d(h.date),
        h.forAllEmployees !== false,
        h.isActive !== false,
        ts(h.createdAt) || new Date(),
      ],
    );
    const hid = r.rows[0].id;
    for (const dep of h.departments || []) {
      const did = idmap.department[dep.departmentId || dep.id];
      if (did)
        await pool.query(
          "INSERT INTO holiday_department VALUES($1,$2) ON CONFLICT DO NOTHING",
          [hid, did],
        );
    }
  }
  counts.holidays = load("holidays").length;

  // Cycles (+ audit from cycle-audit if present)
  const auditByCycle = {};
  for (const a of load("cycle-audit")) auditByCycle[a.cycleClosingId] = a.audit;
  for (const c of load("cycle")) {
    const r = await pool.query(
      `INSERT INTO cycle(external_id,start_date,end_date,status,created_at) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(external_id) DO UPDATE SET start_date=EXCLUDED.start_date,end_date=EXCLUDED.end_date,
         status=EXCLUDED.status RETURNING id`,
      [
        c.cycleClosingId,
        d(c.startDate),
        d(c.endDate),
        c.status || "Open",
        new Date(),
      ],
    );
    const cid = r.rows[0].id;
    const audit = auditByCycle[c.cycleClosingId] || [];
    await pool.query("DELETE FROM cycle_audit WHERE cycle_id=$1", [cid]);
    for (const a of audit) {
      await pool.query(
        `INSERT INTO cycle_audit(cycle_id,user_name,action,reason,changed_at) VALUES($1,$2,$3,$4,$5)`,
        [
          cid,
          a.user?.userName || null,
          a.action || null,
          a.reason || null,
          ts(a.changedAt) || new Date(),
        ],
      );
    }
  }
  counts.cycles = load("cycle").length;

  // Tratativas
  const empId = (ext) => idmap.employee[ext] || null;
  for (const x of load("clocking-justifications")) {
    const eid = empId(x.employee?.employeeId);
    if (!eid) continue;
    await pool.query(
      `INSERT INTO clocking_justification(external_id,employee_id,reference_date,description,status,created_at)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(external_id) DO UPDATE SET status=EXCLUDED.status`,
      [
        x.clockingJustificationId,
        eid,
        d(x.referenceDate),
        x.description || null,
        x.status || "Pending",
        ts(x.createdAt) || new Date(),
      ],
    );
  }
  counts.justifications = load("clocking-justifications").length;
  for (const x of load("absence-leaves")) {
    const eid = empId(x.employee?.employeeId);
    if (!eid) continue;
    await pool.query(
      `INSERT INTO absence_leave(external_id,employee_id,start_date,end_date,description,status,attachments_count,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(external_id) DO UPDATE SET status=EXCLUDED.status`,
      [
        x.absenceLeaveId,
        eid,
        d(x.startDate),
        d(x.endDate),
        x.description || null,
        x.status || "Pending",
        x.attachmentsCount || 0,
        ts(x.createdAt) || new Date(),
      ],
    );
  }
  for (const x of load("excused-absences")) {
    const eid = empId(x.employee?.employeeId);
    if (!eid) continue;
    await pool.query(
      `INSERT INTO excused_absence(external_id,employee_id,date,start_time,end_time,description,status,attachments_count,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(external_id) DO UPDATE SET status=EXCLUDED.status`,
      [
        x.excusedAbsenceId,
        eid,
        d(x.date),
        x.startTime || null,
        x.endTime || null,
        x.description || null,
        x.status || "Pending",
        x.attachmentsCount || 0,
        ts(x.createdAt) || new Date(),
      ],
    );
  }
  for (const x of load("vacations")) {
    const eid = empId(x.employee?.employeeId);
    if (!eid) continue;
    await pool.query(
      `INSERT INTO vacation(external_id,employee_id,start_date,end_date,observation,active,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(external_id) DO UPDATE SET active=EXCLUDED.active`,
      [
        x.vacationId,
        eid,
        d(x.startDate),
        d(x.endDate),
        x.observation || null,
        x.isActive !== false,
        ts(x.createdAt) || new Date(),
      ],
    );
  }
  counts.vacations = load("vacations").length;

  // Clockings (big) — sort chronologically, assign NSR sequentially, batched insert.
  const clk = load("clockings")
    .filter((c) => empId(c.employee?.employeeId))
    .sort((a, b) =>
      a.registerDate < b.registerDate
        ? -1
        : a.registerDate > b.registerDate
          ? 1
          : a.clockingId < b.clockingId
            ? -1
            : 1,
    );
  await pool.query("TRUNCATE clocking RESTART IDENTITY");
  const CH = 500;
  let ins = 0;
  for (let i = 0; i < clk.length; i += CH) {
    const batch = clk.slice(i, i + CH);
    const vals = [],
      ph = [];
    batch.forEach((c, k) => {
      const b = k * 10;
      ph.push(
        `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10})`,
      );
      vals.push(
        i + k + 1,
        c.clockingId,
        empId(c.employee.employeeId),
        ts(c.registerDate),
        c.dataSource || null,
        !!c.hasGps,
        c.ip || null,
        c.latitude ?? null,
        c.longitude ?? null,
        c.deviceModel || null,
      );
    });
    await pool.query(
      `INSERT INTO clocking(nsr,external_id,employee_id,register_date,source,has_gps,ip,latitude,longitude,device_model)
       VALUES ${ph.join(",")} ON CONFLICT(external_id) DO NOTHING`,
      vals,
    );
    ins += batch.length;
    if (i % 5000 === 0)
      process.stdout.write(`\r  clockings ${ins}/${clk.length}   `);
  }
  // keep the sequence ahead of seeded NSRs for future live punches
  await pool.query(
    `SELECT setval('clocking_nsr_seq', GREATEST((SELECT COALESCE(max(nsr),0) FROM clocking),1))`,
  );
  counts.clockings = ins;
  process.stdout.write("\n");

  await pool.query(
    `INSERT INTO sync_meta(key,value) VALUES('last_seed', $1)
     ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
    [JSON.stringify({ at: new Date().toISOString(), counts })],
  );
  console.log("seed done:", JSON.stringify(counts));
  await pool.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
