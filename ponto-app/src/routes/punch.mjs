// Batida de ponto do colaborador (quiosque/app): identifica por crachá + PIN.
import { Router } from "express";
import bcrypt from "bcryptjs";
import { q } from "../db.mjs";
import { h } from "../util.mjs";
import { registerClocking } from "./clockings.mjs";

const r = Router();

// Público (sem JWT de gestor). O colaborador se identifica por crachá + PIN.
r.post(
  "/punch",
  h(async (req, res) => {
    const { badge, pin, latitude, longitude } = req.body || {};
    if (!badge || !pin)
      return res.status(400).json({ error: "crachá e PIN são obrigatórios" });
    const { rows } = await q(
      "SELECT id,name,pin_hash,active FROM employee WHERE badge=$1",
      [String(badge)],
    );
    const emp = rows[0];
    if (
      !emp ||
      !emp.active ||
      !emp.pin_hash ||
      !(await bcrypt.compare(String(pin), emp.pin_hash))
    )
      return res.status(401).json({ error: "crachá ou PIN inválido" });
    const row = await registerClocking({
      employeeId: emp.id,
      registerDate: new Date().toISOString(),
      source: "App",
      latitude,
      longitude,
      hasGps: latitude != null,
      ip: req.headers["x-forwarded-for"] || req.socket.remoteAddress,
    });
    res
      .status(201)
      .json({
        employee: emp.name,
        nsr: row.nsr,
        registerDate: row.register_date,
      });
  }),
);

export default r;
