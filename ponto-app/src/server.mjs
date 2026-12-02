import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import "dotenv/config";
import { q } from "./db.mjs";
import { authMiddleware, sign, verifyPwd } from "./auth.mjs";
import { h } from "./util.mjs";
import resources from "./routes/resources.mjs";
import clockings from "./routes/clockings.mjs";
import punch from "./routes/punch.mjs";

const app = express();
app.use(express.json({ limit: "1mb" }));

const here = dirname(fileURLToPath(import.meta.url));
app.use(express.static(join(here, "..", "public")));

const api = express.Router();

// saúde
api.get(
  "/health",
  h(async (_req, res) => {
    const meta =
      (await q("SELECT value FROM sync_meta WHERE key='last_seed'")).rows[0]
        ?.value || null;
    res.json({ ok: true, lastSeed: meta });
  }),
);

// login do gestor
api.post(
  "/auth/login",
  h(async (req, res) => {
    const { login, password } = req.body || {};
    if (!login || !password)
      return res.status(400).json({ error: "login e senha são obrigatórios" });
    const { rows } = await q(
      "SELECT * FROM app_user WHERE (email=$1) AND active=true",
      [String(login).toLowerCase()],
    );
    const u = rows[0];
    if (!u || !(await verifyPwd(password, u.password_hash)))
      return res.status(401).json({ error: "credenciais inválidas" });
    res.json({ token: sign(u), expiresAt: null });
  }),
);

// ponto público do colaborador
api.use(punch);

// daqui pra baixo exige autenticação (gestor ou api key)
api.use(authMiddleware);

api.get(
  "/auth/me",
  h(async (req, res) => {
    if (req.auth.type !== "user")
      return res.json({
        type: "apikey",
        name: req.auth.key.name,
        scopes: req.auth.scopes,
      });
    const u = req.auth.user;
    const company =
      (await q("SELECT id,name,trade_name,document,email FROM company LIMIT 1"))
        .rows[0] || null;
    const perms = u.permission_group_id
      ? (
          await q(
            "SELECT permission FROM permission_group_permission WHERE group_id=$1",
            [u.permission_group_id],
          )
        ).rows.map((x) => x.permission)
      : [];
    res.json({
      userId: u.id,
      name: u.name,
      isSuperAdmin: u.is_super_admin,
      hasGeneralPermission: u.has_general_permission,
      permissions: perms,
      company,
    });
  }),
);

api.use(resources);
api.use(clockings);

app.use("/api/v1", api);

// handler central de erros
app.use((err, _req, res, _next) => {
  console.error(err);
  res
    .status(500)
    .json({
      error: "erro interno",
      detail:
        process.env.NODE_ENV === "production"
          ? undefined
          : String(err.message || err),
    });
});

const PORT = process.env.PORT || 8090;
app.listen(PORT, () =>
  console.log(`Scala Ponto API em http://localhost:${PORT}`),
);
