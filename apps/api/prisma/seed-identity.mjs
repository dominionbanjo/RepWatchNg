// Identity seed for RepWatch NG (Stage 3).
//
// Idempotent: upserts the nine roles, the permission catalogue and the
// role permission grants from packages/shared/src/identity-matrix.json,
// the same matrix the API enforces at runtime (docs/blueprint/
// 06-rbac-matrix.md). Grants carry requires_scope for the scoped rows
// (Regional Moderator permissions and the moderator evidence rows), so
// the geographic layer of Section 6.2 is data, not code branches.
//
// Imported by seed.mjs after the geography seed. Safe to re-run: stale
// grants removed from the matrix are deleted from the role.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const matrixPath = join(here, "..", "..", "..", "packages", "shared", "src", "identity-matrix.json");
const matrix = JSON.parse(readFileSync(matrixPath, "utf8"));

export async function seedIdentity(prisma) {
  const permissionIdByKey = new Map();
  for (const permission of matrix.permissions) {
    const row = await prisma.permission.upsert({
      where: { key: permission.key },
      update: { description: permission.description },
      create: { key: permission.key, description: permission.description },
    });
    permissionIdByKey.set(permission.key, row.id);
  }
  console.log(`permissions upserted: ${matrix.permissions.length}`);

  let grantCount = 0;
  for (const roleDef of matrix.roles) {
    const role = await prisma.role.upsert({
      where: { key: roleDef.key },
      update: { name: roleDef.label, description: roleDef.description },
      create: { key: roleDef.key, name: roleDef.label, description: roleDef.description },
    });

    const desiredPermissionIds = [];
    const grants = [
      ...roleDef.permissions.map((key) => ({ key, requiresScope: false })),
      ...roleDef.scopedPermissions.map((key) => ({ key, requiresScope: true })),
    ];
    for (const grant of grants) {
      const permissionId = permissionIdByKey.get(grant.key);
      if (!permissionId) throw new Error(`role ${roleDef.key} references unknown permission ${grant.key}`);
      desiredPermissionIds.push(permissionId);
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: { requiresScope: grant.requiresScope },
        create: { roleId: role.id, permissionId, requiresScope: grant.requiresScope },
      });
      grantCount += 1;
    }

    const stale = await prisma.rolePermission.deleteMany({
      where: { roleId: role.id, permissionId: { notIn: desiredPermissionIds } },
    });
    if (stale.count > 0) console.log(`role ${roleDef.key}: removed ${stale.count} stale grants`);
  }
  console.log(`roles upserted: ${matrix.roles.length}, role permission grants upserted: ${grantCount}`);

  const [roleCount, permissionCount] = await Promise.all([
    prisma.role.count(),
    prisma.permission.count(),
  ]);
  if (roleCount !== matrix.roles.length || permissionCount !== matrix.permissions.length) {
    throw new Error(
      `identity seed counts mismatch: roles ${roleCount} (expected ${matrix.roles.length}), permissions ${permissionCount} (expected ${matrix.permissions.length})`,
    );
  }
  return { roles: roleCount, permissions: permissionCount, grants: grantCount };
}
