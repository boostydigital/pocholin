// Guarda el token de Kommo en Supabase y lo publica como secret de las Edge Functions.
// Pocholin usa long-lived token (no OAuth refresh).
//
// Usage: node --env-file=.env.local scripts/save-kommo-credentials.mjs

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ACCESS_TOKEN = process.env.SUPABASE_ACCESS_TOKEN; // para Management API
const KOMMO_TOKEN = process.env.KOMMO_LONG_LIVED_TOKEN; // "Bearer eyJ..."
const KOMMO_SUBDOMAIN = process.env.KOMMO_SUBDOMAIN ?? "pocholinit";
const PROJECT_REF = "abxqhnugcbbfdhlxqmrr";

if (!SUPABASE_URL || !SERVICE_ROLE || !KOMMO_TOKEN) {
  console.error("✗ Faltan vars: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, KOMMO_LONG_LIVED_TOKEN");
  process.exit(1);
}

const KOMMO_API_BASE = `https://${KOMMO_SUBDOMAIN}.kommo.com/api/v4`;

// 1. Verificar token contra la API de Kommo
console.log(`→ Verificando token Kommo (${KOMMO_SUBDOMAIN}.kommo.com)...`);
const accountRes = await fetch(`${KOMMO_API_BASE}/account`, {
  headers: { Authorization: KOMMO_TOKEN },
});
if (!accountRes.ok) {
  const err = await accountRes.text();
  console.error(`✗ Token inválido: ${accountRes.status} ${err}`);
  process.exit(1);
}
const account = await accountRes.json();
console.log(`  ✓ Cuenta: ${account.name} (id: ${account.id}, currency: ${account.currency})`);

// Decodificar JWT para extraer expiración
const tokenPart = KOMMO_TOKEN.replace("Bearer ", "").replace("bearer ", "");
const payload = JSON.parse(Buffer.from(tokenPart.split(".")[1], "base64url").toString());
const expiresAt = new Date(payload.exp * 1000).toISOString();
console.log(`  ✓ Token expira: ${expiresAt}`);

// 2. Guardar en la tabla kommo_credentials
console.log("\n→ Guardando en kommo_credentials...");
const upsertRes = await fetch(`${SUPABASE_URL}/rest/v1/kommo_credentials`, {
  method: "POST",
  headers: {
    apikey: SERVICE_ROLE,
    Authorization: `Bearer ${SERVICE_ROLE}`,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=representation",
  },
  body: JSON.stringify({
    subdomain: KOMMO_SUBDOMAIN,
    client_id: "",
    encrypted_access_token: tokenPart,
    encrypted_refresh_token: null,
    token_expires_at: expiresAt,
    api_domain: `${KOMMO_SUBDOMAIN}.kommo.com`,
    account_id: account.id,
    is_active: true,
  }),
});

if (!upsertRes.ok) {
  const err = await upsertRes.text();
  // Puede ser conflicto de unique — intentar update
  console.log(`  → Intentando update del singleton activo...`);
  const existing = await fetch(`${SUPABASE_URL}/rest/v1/kommo_credentials?is_active=eq.true&limit=1`, {
    headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` },
  });
  const rows = await existing.json();
  if (rows && rows.length > 0) {
    const updateRes = await fetch(`${SUPABASE_URL}/rest/v1/kommo_credentials?id=eq.${rows[0].id}`, {
      method: "PATCH",
      headers: {
        apikey: SERVICE_ROLE,
        Authorization: `Bearer ${SERVICE_ROLE}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        encrypted_access_token: tokenPart,
        token_expires_at: expiresAt,
        api_domain: `${KOMMO_SUBDOMAIN}.kommo.com`,
        account_id: account.id,
      }),
    });
    if (!updateRes.ok) throw new Error(`update: ${updateRes.status}`);
    console.log(`  ✓ Singleton actualizado`);
  }
} else {
  console.log(`  ✓ Credenciales guardadas`);
}

// 3. Publicar secrets a las Edge Functions (si hay SUPABASE_ACCESS_TOKEN)
if (!ACCESS_TOKEN) {
  console.log("\n⚠ SUPABASE_ACCESS_TOKEN no configurado — skipping secrets de Edge Functions.");
  console.log("  Configura manualmente en el dashboard de Supabase o agrega SUPABASE_ACCESS_TOKEN al .env.local.");
} else {
  console.log("\n→ Publicando secrets a Edge Functions...");
  const secrets = {
    KOMMO_ACCESS_TOKEN: KOMMO_TOKEN,
    KOMMO_API_BASE: KOMMO_API_BASE,
    KOMMO_ACCOUNT_ID: String(account.id),
    KOMMO_SUBDOMAIN: KOMMO_SUBDOMAIN,
  };

  const secretsRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/secrets`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(Object.entries(secrets).map(([name, value]) => ({ name, value }))),
  });

  if (!secretsRes.ok) {
    const err = await secretsRes.text();
    console.error(`  ⚠ secrets failed: ${secretsRes.status} ${err}`);
  } else {
    console.log(`  ✓ Secrets publicados: ${Object.keys(secrets).join(", ")}`);
  }
}

console.log(`
✓ Kommo credentials guardadas.

Próximos pasos:
1. Si no publicaste secrets automáticamente, ve al dashboard de Supabase → Edge Functions → Secrets y agrega:
   KOMMO_ACCESS_TOKEN=${KOMMO_TOKEN.slice(0, 30)}...
   KOMMO_API_BASE=${KOMMO_API_BASE}
   KOMMO_ACCOUNT_ID=${account.id}
   KOMMO_RESPONSE_FIELD_ID=805149
   SALESBOT_WA_ID=<pendiente>
   SALESBOT_IG_ID=<pendiente>
   SALESBOT_FB_ID=<pendiente>
   SALESBOT_TT_ID=<pendiente>

2. Cuando estén configurados los salesbots, actualiza los IDs en Settings del dashboard.
`);
