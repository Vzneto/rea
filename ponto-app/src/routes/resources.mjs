// Leitura dos cadastros e tratativas. Envelope de paginação padrão.
import { Router } from "express";
import { q } from "../db.mjs";
import { pageParams, pageEnvelope, h } from "../util.mjs";

const r = Router();

// Lista genérica paginada + busca por nome/descrição
function list(
  table,
  {
    search = [],
    order = "created_at DESC",
    select = "*",
    join = "",
    where = [],
  } = {},
) {
  return h(async (req, res) => {
    const { page, perPage, offset } = pageParams(req);
    const cond = [...where],
      params = [];
    if (req.query.active === "true") cond.push("t.active = true");
    if (req.query.active === "false") cond.push("t.active = false");
    if (req.query.q && search.length) {
      params.push(`%${req.query.q}%`);
      cond.push(
        "(" +
          search.map((c) => `${c} ILIKE $${params.length}`).join(" OR ") +
          ")",
      );
    }
    const w = cond.length ? "WHERE " + cond.join(" AND ") : "";
    const total = Number(
      (await q(`SELECT count(*) FROM ${table} t ${join} ${w}`, params)).rows[0]
        .count,
    );
    params.push(perPage, offset);
    const { rows } = await q(
      `SELECT ${select} FROM ${table} t ${join} ${w} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json(pageEnvelope(rows, total, page, perPage));
  });
}

const empJoin =
  "LEFT JOIN department d ON d.id=t.department_id LEFT JOIN role ro ON ro.id=t.role_id LEFT JOIN workday wd ON wd.id=t.workday_id";
r.get(
  "/employees",
  list("employee", {
    search: ["t.name", "t.email", "t.badge", "t.document"],
    order: "t.name ASC",
    join: empJoin,
    select:
      "t.id,t.name,t.badge,t.email,t.document,t.pis,t.active,t.admission_date,t.scale,t.daily_hours,t.has_comp_time, json_build_object('id',d.id,'name',d.name) department, json_build_object('id',ro.id,'name',ro.name) role, json_build_object('id',wd.id,'name',wd.name) workday",
  }),
);
r.get(
  "/employees/:id",
  h(async (req, res) => {
    const { rows } = await q(
      `SELECT t.*, json_build_object('id',d.id,'name',d.name) department,
     json_build_object('id',ro.id,'name',ro.name) role, json_build_object('id',wd.id,'name',wd.name) workday
     FROM employee t ${empJoin} WHERE t.id=$1`,
      [req.params.id],
    );
    if (!rows[0]) return res.status(404).json({ error: "não encontrado" });
    delete rows[0].pin_hash;
    res.json(rows[0]);
  }),
);

r.get(
  "/departments",
  list("department", {
    search: ["t.name"],
    order: "t.name ASC",
    select:
      "t.*, (SELECT count(*) FROM employee e WHERE e.department_id=t.id) employee_quantity",
  }),
);
r.get(
  "/roles",
  list("role", {
    search: ["t.name"],
    order: "t.name ASC",
    select:
      "t.*, (SELECT count(*) FROM employee e WHERE e.role_id=t.id) employee_quantity",
  }),
);
r.get(
  "/workdays",
  list("workday", {
    search: ["t.name"],
    order: "t.name ASC",
    select:
      "t.*, (SELECT count(*) FROM employee e WHERE e.workday_id=t.id) employee_quantity, (SELECT json_agg(p) FROM workday_period p WHERE p.workday_id=t.id) periods",
  }),
);
r.get(
  "/holidays",
  list("holiday", { search: ["t.description"], order: "t.date DESC" }),
);
r.get(
  "/vacations",
  list("vacation", {
    order: "t.start_date DESC",
    select: "t.*, json_build_object('id',e.id,'name',e.name) employee",
    join: "JOIN employee e ON e.id=t.employee_id",
  }),
);
r.get(
  "/comp-time-policies",
  list("comp_time_policy", { search: ["t.name"], order: "t.name ASC" }),
);
r.get(
  "/permission-groups",
  list("permission_group", {
    search: ["t.name"],
    order: "t.name ASC",
    select:
      "t.*, (SELECT count(*) FROM app_user u WHERE u.permission_group_id=t.id) administrators_count",
  }),
);
r.get(
  "/users",
  list("app_user", {
    search: ["t.name", "t.email"],
    order: "t.name ASC",
    select:
      "t.id,t.name,t.email,t.active,t.has_general_permission,t.is_super_admin,t.created_at, json_build_object('id',g.id,'name',g.name) permission_group",
    join: "LEFT JOIN permission_group g ON g.id=t.permission_group_id",
  }),
);

// Tratativas com status + colaborador
const withEmp = "JOIN employee e ON e.id=t.employee_id";
const empObj = "json_build_object('id',e.id,'name',e.name) employee";
r.get(
  "/clocking-justifications",
  list("clocking_justification", {
    order: "t.reference_date DESC",
    join: withEmp,
    select: `t.*, ${empObj}`,
  }),
);
r.get(
  "/absence-leaves",
  list("absence_leave", {
    order: "t.start_date DESC",
    join: withEmp,
    select: `t.*, ${empObj}`,
  }),
);
r.get(
  "/excused-absences",
  list("excused_absence", {
    order: "t.date DESC",
    join: withEmp,
    select: `t.*, ${empObj}`,
  }),
);

// Ciclos + auditoria
r.get("/cycle", list("cycle", { order: "t.start_date DESC" }));
r.get(
  "/cycle/:id/audit",
  h(async (req, res) => {
    const { rows } = await q(
      "SELECT * FROM cycle_audit WHERE cycle_id=$1 ORDER BY changed_at DESC",
      [req.params.id],
    );
    res.json(rows);
  }),
);

export default r;
