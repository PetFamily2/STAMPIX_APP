export type RestorableBusiness = {
  externalId?: string;
  ownerUserId?: string;
  isActive?: boolean;
};

export type RestorableProgram = {
  isActive?: boolean;
  isArchived?: boolean;
  archivedAt?: number;
  status?: string;
};

export function selectVerifiedBusinesses<T extends RestorableBusiness>(
  businesses: readonly T[],
  externalIds: readonly string[]
) {
  const allowed = new Set(externalIds);
  return businesses.filter(
    (business) =>
      typeof business.externalId === 'string' &&
      allowed.has(business.externalId) &&
      typeof business.ownerUserId === 'string' &&
      business.ownerUserId.length > 0
  );
}

export function programNeedsActivityRestore(program: RestorableProgram) {
  return (
    program.status === 'active' &&
    program.isActive === false &&
    program.isArchived !== true &&
    program.archivedAt === undefined
  );
}

export function ownerActivityPatch(
  user: {
    customerOnboardedAt?: number;
    businessOnboardedAt?: number;
    activeMode?: string;
    createdAt?: number;
  },
  now: number
) {
  const stamp =
    typeof user.createdAt === 'number' && user.createdAt > 0
      ? user.createdAt
      : now;
  const patch: {
    customerOnboardedAt?: number;
    businessOnboardedAt?: number;
  } = {};
  if (
    typeof user.customerOnboardedAt !== 'number' ||
    user.customerOnboardedAt <= 0
  ) {
    patch.customerOnboardedAt = stamp;
  }
  if (
    typeof user.businessOnboardedAt !== 'number' ||
    user.businessOnboardedAt <= 0
  ) {
    patch.businessOnboardedAt = stamp;
  }
  return patch;
}
