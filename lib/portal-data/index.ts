/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** Portal data layer (Phase 4 slice A). See types.ts for the contract. */

export * from "./types.ts";
export * from "./service.ts";
export * from "./signed-links.ts";
export { createPostgresPortalRepository } from "./postgres-repository.ts";
export {
  getPortalService,
  portalServiceStatus,
  readPortalDataEnv,
  selectPortalData,
  type PortalDataEnv,
  type PortalDataSelection,
  type PortalServiceStatus,
  type WiredPortalDeps,
} from "./factory.ts";
