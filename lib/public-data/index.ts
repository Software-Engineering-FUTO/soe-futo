/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** Public data layer (Phase 3 / FR-1). See types.ts for the contract. */

export * from "./types.ts";
export {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  normalizeCourseCode,
  normalizePage,
} from "./pagination.ts";
export { createPostgresPublicDataRepository } from "./postgres-repository.ts";
export { createSamplePublicDataRepository } from "./sample-repository.ts";
export { loadPublicList, type PublicListResult } from "./load.ts";
export {
  readPublicDataEnv,
  selectPublicData,
  type PublicDataEnv,
  type PublicDataSelection,
} from "./factory.ts";
