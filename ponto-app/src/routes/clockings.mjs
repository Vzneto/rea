// Marcações: leitura com filtros (colaborador, período) e registro de ponto.
import { Router } from "express";
import { q, tx } from "../db.mjs";
import { pageParams, pageEnvelope, h } from "../util.mjs";
import { requireWrite } from "../auth.mjs";

const r = Router();

r.get(
  "/clockings",
  h(async (req, res) => {
    const { page, perPage, offset } = pageParams(req);
    const cond = [],
      params = [];
    if (req.query.employeeId) {
      params.push(req.query.employeeId);
      cond.push(`t.employee_id=$${params.length}`);
    }
    if (req.query.startDate) {
      params.push(req.query.startDate);
      cond.push(`t.register_date >= $${params.length}`);
    }
    if (req.query.endDate) {
      params.push(req.query.endDate + " 23:59:59");
      cond.push(`t.register_date <= $${params.length}`);
    }
    if (req.query.active === "true") cond.push("t.active=true");
    if (req.query.active === "false") cond.push("t.active=false");
    const w = cond.length ? "WHERE " + cond.join(" AND ") : "";
    const total = Number(
      (await q(`SELECT count(*) FROM clocking t ${w}`, params)).rows[0].count,
    );
    params.push(perPage, offset);
    const { rows } = await q(
      `SELECT t.id,t.nsr,t.register_date,t.source,t.has_gps,t.ip,t.latitude,t.longitude,t.device_model,t.active,
       json_build_object('id',e.id,'name',e.name,'badge',e.badge) employee
     FROM clocking t JOIN employee e ON e.id=t.employee_id ${w}
     ORDER BY t.register_date DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json(pageEnvelope(rows, total, page, perPage));
  }),
);

r.get(
  "/clockings/:id",
  h(async (req, res) => {
    const { rows } = await q(
      `SELECT t.*, json_build_object('id',e.id,'name',e.name,'badge',e.badge) employee
     FROM clocking t JOIN employee e ON e.id=t.employee_id WHERE t.id=$1`,
      [req.params.id],
    );
    if (!rows[0]) return res.status(404).json({ error: "não encontrado" });
    res.json(rows[0]);
  }),
);

// Registro manual pelo gestor / integração (fonte "Request")
r.post(
  "/clockings",
  requireWrite,
  h(async (req, res) => {
    const {
      employeeId,
      registerDate,
      source = "Request",
      latitude,
      longitude,
      ip,
      deviceModel,
    } = req.body || {};
    if (!employeeId || !registerDate)
      return res
        .status(400)
        .json({ error: "employeeId e registerDate são obrigatórios" });
    const row = await registerClocking({
      employeeId,
      registerDate,
      source,
      latitude,
      longitude,
      ip,
      deviceModel,
      hasGps: latitude != null,
    });
    if (!row)
      return res.status(404).json({ error: "colaborador não encontrado" });
    res.status(201).json(row);
  }),
);

r.patch(
  "/clockings/:id/inactivate",
  requireWrite,
  h(async (req, res) => {
    const { rows } = await q(
      "UPDATE clocking SET active=false WHERE id=$1 RETURNING id,active",
      [req.params.id],
    );
    if (!rows[0]) return res.status(404).json({ error: "não encontrado" });
    res.json(rows[0]);
  }),
);
r.patch(
  "/clockings/:id/activate",
  requireWrite,
  h(async (req, res) => {
    const { rows } = await q(
      "UPDATE clocking SET active=true WHERE id=$1 RETURNING id,active",
      [req.params.id],
    );
    if (!rows[0]) return res.status(404).json({ error: "não encontrado" });
    res.json(rows[0]);
  }),
);

// NSR atômico + insert
export async function registerClocking(c) {
  return tx(async (client) => {
    const emp = await client.query(
      "SELECT id FROM employee WHERE id=$1 AND active=true",
      [c.employeeId],
    );
    if (!emp.rows[0]) return null;
    const nsr = (await client.query("SELECT nextval('clocking_nsr_seq') n"))
      .rows[0].n;
    const { rows } = await client.query(
      `INSERT INTO clocking(nsr,employee_id,register_date,source,has_gps,ip,latitude,longitude,device_model)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,nsr,register_date,source`,
      [
        nsr,
        c.employeeId,
        c.registerDate,
        c.source || "Request",
        !!c.hasGps,
        c.ip || null,
        c.latitude ?? null,
        c.longitude ?? null,
        c.deviceModel || null,
      ],
    );
    return rows[0];
  });
}

export default r;
