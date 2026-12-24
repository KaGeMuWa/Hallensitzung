import { Pool } from "pg"
import { auth } from "./auth-server"

export async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL
  const password = process.env.ADMIN_PASSWORD
  const name = process.env.ADMIN_NAME || "Admin"

  if (!email || !password) {
    console.log("[seed] ADMIN_EMAIL or ADMIN_PASSWORD not set, skipping")
    return
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL })

  try {
    // The admin's address comes from our own config, so it needs no verification
    // email. This also repairs admins created before the seed marked them verified.
    const verified = await pool.query(
      'UPDATE "user" SET "emailVerified" = TRUE WHERE email = $1 AND role = $2 AND NOT "emailVerified"',
      [email.toLowerCase(), "admin"]
    )
    if (verified.rowCount) {
      console.log(`[seed] Marked admin email as verified: ${email}`)
    }

    // Check if any users exist
    const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM "user"')
    if (rows[0].count > 0) {
      console.log("[seed] Users already exist, skipping admin seed")
      return
    }

    // Use BetterAuth's admin API (ensures correct password hashing). Unlike
    // sign-up, it sets the role directly and sends no verification email.
    await auth.api.createUser({
      body: { email, password, name, role: "admin", data: { emailVerified: true } },
    })
    console.log(`[seed] Admin user created: ${name} (${email})`)
  } catch (err: any) {
    console.error("[seed] Failed to seed admin:", err?.message || err)
  } finally {
    await pool.end()
  }
}
