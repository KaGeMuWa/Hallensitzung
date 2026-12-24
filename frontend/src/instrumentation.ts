export async function register() {
  // Only run on the server, and only in development
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { seedAdmin } = await import("./lib/seed")
    await seedAdmin()

    // Not awaited, so an unreachable mail server does not delay startup
    const { checkMailConnection } = await import("./lib/mail")
    void checkMailConnection()
  }
}
