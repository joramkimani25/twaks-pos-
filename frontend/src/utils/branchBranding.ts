export interface BranchLike {
  id?: string;
  name?: string;
}

const BRANCH_LOGO_BY_ID: Record<string, string> = {
  t_wakas: '/T-WAKS%20HARDWARE.png',
  t_two: '/t-two%20logo.png',
  kabucho_gee: '/kabucho%20gee%20hardware%20logo.png',
  hardwood_junior: '/hardwood%20junior%20logo.png',
  hardwood_jr: '/hardwood%20junior%20logo.png',
};

const BRANCH_LOGO_BY_NAME: Record<string, string> = {
  TWAKAS: BRANCH_LOGO_BY_ID.t_wakas,
  TTWO: BRANCH_LOGO_BY_ID.t_two,
  KABUCHOGEE: BRANCH_LOGO_BY_ID.kabucho_gee,
  HARDWOODJUNIOR: BRANCH_LOGO_BY_ID.hardwood_junior,
};

function normalizeName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function getBranchLogo(branch?: BranchLike | null): string {
  if (!branch) return '/logo.png';

  const byId = (branch.id || '').trim().toLowerCase();
  if (byId && BRANCH_LOGO_BY_ID[byId]) return BRANCH_LOGO_BY_ID[byId];

  const normalized = normalizeName((branch.name || '').trim());
  if (normalized && BRANCH_LOGO_BY_NAME[normalized]) return BRANCH_LOGO_BY_NAME[normalized];

  return '/logo.png';
}
