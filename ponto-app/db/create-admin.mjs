// Cria/atualiza um usuário gestor com senha. Uso:
//   node db/create-admin.mjs "Nome" email@scala.com senha123
import { pool } from "../src/db.mjs";
import { hash } from "../src/auth.mjs";

const [name, email, password] = process.argv.slice(2);
if (!name || !email || !password) {
  console.error('uso: node db/create-admin.mjs "Nome" email senha');
  process.exit(1);
}
const run = async () => {
  const pw = await hash(password);
  await pool.query(
    `INSERT INTO app_user(name,email,password_hash,has_general_permission,is_super_admin,active)
     VALUES($1,$2,$3,true,true,true)
     ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name,password_hash=EXCLUDED.password_hash,
       has_general_permission=true,is_super_admin=true,active=true`,
    [name, email.toLowerCase(), pw],
  );
  console.log("admin pronto:", email);
  await pool.end();
};
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
