/** Build-time site profile: main (3 branches) or hardwood (standalone). */
export const posSite = String(import.meta.env.VITE_POS_SITE ?? 'main').toLowerCase();

export const isHardwoodSite =
  posSite === 'hardwood' || posSite === 'hardwood_junior';

export const siteTitle = isHardwoodSite ? 'HARDWOOD JUNIOR' : 'T-WAKAS HARDWARE';

export const siteSubtitle = isHardwoodSite
  ? 'Point of Sale'
  : 'Point of Sale System';
