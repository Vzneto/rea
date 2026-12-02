import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { q } from "./db.mjs";

const SECRET = process.env.JWT_SECRET || "dev-change-me";
const TTL = process.env.JWT_TTL || "12h";

export const hash = (pwd) => bcrypt.hash(pwd, 10);
export const verifyPwd = (pwd, h) => bcrypt.compare(pwd, h || "");
export const sign = (user) =>
  jwt.sign(
    { sub: user.id, name: user.name, admin: user.is_super_admin },
    SECRET,
    { expiresIn: TTL },
  );

// Gestor (JWT) ou integração (API key) — popula req.auth
export async function authMiddleware(req, res, next) {
  const h = req.headers.authorization || "";
  const bearer = h.startsWith("Bearer ") ? h.slice(7) : null;
  const apiKey = req.headers["x-api-key"];
  try {
    if (bearer) {
      const p = jwt.verify(bearer, SECRET);
      const { rows } = await q(
        "SELECT id,name,is_super_admin,has_general_permission,permission_group_id,active FROM app_user WHERE id=$1",
        [p.sub],
      );
      if (!rows[0] || !rows[0].active)
        return res.status(401).json({ error: "sessão inválida" });
      req.auth = { type: "user", user: rows[0] };
      return next();
    }
    if (apiKey) {
      const { rows } = await q(
        "SELECT id,name,scopes,key_hash,active FROM api_key WHERE active=true",
      );
      for (const k of rows) {
        if (await bcrypt.compare(apiKey, k.key_hash)) {
          q("UPDATE api_key SET last_used_at=now() WHERE id=$1", [k.id]).catch(
            () => {},
          );
          req.auth = { type: "apikey", key: k, scopes: k.scopes };
          return next();
        }
      }
      return res.status(401).json({ error: "api key inválida" });
    }
    return res.status(401).json({ error: "não autenticado" });
  } catch (e) {
    return res.status(401).json({ error: "token inválido" });
  }
}

// Exige escopo de escrita (gestor sempre pode; api key precisa do scope 'write')
export function requireWrite(req, res, next) {
  if (req.auth?.type === "user") return next();
  if (req.auth?.scopes?.includes("write")) return next();
  return res.status(403).json({ error: "somente leitura" });
}
