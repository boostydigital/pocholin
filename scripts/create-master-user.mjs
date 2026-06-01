// Crea el usuario master del dashboard de Pocholin.
// Usage: node --env-file=.env.local scripts/create-master-user.mjs

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MASTER_EMAIL = "pocholinit@gmail.com";

if (!SUPABASE_URL || !SERVICE_ROLE) {
  console.error("✗ NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY requeridos en .env.local");
  process.exit(1);
}

async function main() {
  console.log(`→ Creando usuario master: ${MASTER_EMAIL}`);

  // Verificar si ya existe
  const listRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?email=${encodeURIComponent(MASTER_EMAIL)}`, {
    headers: { Authorization: `Bearer ${SERVICE_ROLE}`, apikey: SERVICE_ROLE },
  });
  if (listRes.ok) {
    const { users } = await listRes.json();
    if (users && users.length > 0) {
      const user = users[0];
      console.log(`  exists  → id: ${user.id}`);
      // Generar recovery link
      const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${user.id}/generate-link`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SERVICE_ROLE}`,
          apikey: SERVICE_ROLE,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ type: "recovery" }),
      });
      if (linkRes.ok) {
        const { action_link } = await linkRes.json();
        console.log(`\n✓ Recovery link (abrir en browser para setear contraseña):\n  ${action_link}`);
      }
      return;
    }
  }

  // Crear usuario
  const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SERVICE_ROLE}`,
      apikey: SERVICE_ROLE,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: MASTER_EMAIL, email_confirm: true }),
  });

  if (!createRes.ok) {
    const err = await createRes.text();
    throw new Error(`create user: ${createRes.status} ${err}`);
  }

  const user = await createRes.json();
  console.log(`  created → id: ${user.id}`);

  // Generar link de setup
  const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${user.id}/generate-link`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SERVICE_ROLE}`,
      apikey: SERVICE_ROLE,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ type: "recovery" }),
  });

  if (linkRes.ok) {
    const { action_link } = await linkRes.json();
    console.log(`\n✓ Recovery link (abrir en browser para setear contraseña):\n  ${action_link}`);
  } else {
    console.log("\n✓ Usuario creado. Ir al dashboard de Supabase para setear contraseña.");
  }
}

main().catch((err) => { console.error("\n✗ Error:", err.message); process.exit(1); });
