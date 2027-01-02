import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AuditService } from "./audit.service";
import { AuthService } from "./auth.service";
import { AuthorizationService } from "./authorization.service";
import {
  AdminCatalogueController,
  AdminUsersController,
  AuditLogsController,
  AuthController,
} from "./controllers";
import { AuthGuard, CsrfOriginGuard, PermissionsGuard } from "./guards";
import { IdentityService } from "./identity.service";
import { PasswordService } from "./password.service";
import { TotpService } from "./totp.service";

/**
 * Identity, permissions and audit (Stage 3).
 *
 * Guards are global: AuthGuard resolves every request to a staff or
 * visitor principal, and PermissionsGuard enforces the permission,
 * scope and MFA layers wherever a route declares them. A future admin
 * endpoint therefore cannot be reached anonymously by omission, and
 * must declare its permissions to answer at all for non-public routes.
 */
@Module({
  controllers: [AuthController, AdminUsersController, AdminCatalogueController, AuditLogsController],
  providers: [
    PasswordService,
    TotpService,
    AuditService,
    AuthorizationService,
    AuthService,
    IdentityService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: CsrfOriginGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [AuthorizationService, AuditService, AuthService, IdentityService],
})
export class IdentityModule {}
