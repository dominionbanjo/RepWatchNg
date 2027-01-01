import "reflect-metadata";
import { PrismaClient } from "@prisma/client";
import { PasswordService } from "../modules/identity/password.service";

/**
 * Bootstrap the first staff account out of band (staff accounts are then
 * created by administrators through POST /admin/users).
 *
 * Usage (after migrations and the identity seed):
 *   ADMIN_EMAIL=you@example.ng ADMIN_PASSWORD='...' ADMIN_NAME='Your Name' \
 *   ADMIN_ROLE=SUPER_ADMINISTRATOR node dist/scripts/create-admin.js
 *
 * ADMIN_ROLE defaults to SUPER_ADMINISTRATOR. Re-running updates the
 * password and ensures the role grant; it writes no audit row because
 * it runs outside a request (no actor exists yet).
 */
async function main(): Promise<void> {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  const name = (process.env.ADMIN_NAME ?? "").trim() || "Administrator";
  const roleKey = (process.env.ADMIN_ROLE ?? "SUPER_ADMINISTRATOR").trim().toUpperCase();

  if (!email.includes("@")) throw new Error("ADMIN_EMAIL must be a valid email address");
  if (password.length < 10) throw new Error("ADMIN_PASSWORD must be at least 10 characters");

  const prisma = new PrismaClient();
  try {
    const role = await prisma.role.findUnique({ where: { key: roleKey as never } });
    if (!role) throw new Error(`unknown ADMIN_ROLE ${roleKey}; run the identity seed first`);

    const passwords = new PasswordService();
    const passwordHash = await passwords.hash(password);
    const user = await prisma.user.upsert({
      where: { email },
      update: { passwordHash, isActive: true },
      create: { email, name, passwordHash },
    });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: role.id } },
      update: {},
      create: { userId: user.id, roleId: role.id },
    });
    console.log(`bootstrap account ready: ${email} (${roleKey}, user ${user.id})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
