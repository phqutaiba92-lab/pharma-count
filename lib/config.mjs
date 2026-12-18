// Provinces (same order as the sheet). `code` is used in usernames, e.g. bgd-k7m2
// `expected` = مجموع المحافظة (initial value from the sheet; editable by admin/rep, null = unknown)
export const PROVINCES = [
  { code: "bgd", name: "بغداد", expected: 4100 },
  { code: "nnw", name: "نينوى", expected: 1275 },
  { code: "bsr", name: "البصرة", expected: 1500 },
  { code: "sld", name: "صلاح الدين", expected: 550 },
  { code: "dyl", name: "ديالى", expected: 1100 },
  { code: "wst", name: "واسط", expected: 756 },
  { code: "msn", name: "ميسان", expected: 573 },
  { code: "dqr", name: "ذي قار", expected: 870 },
  { code: "mth", name: "المثنى", expected: null },
  { code: "bbl", name: "بابل", expected: 945 },
  { code: "krb", name: "كربلاء", expected: 947 },
  { code: "njf", name: "النجف", expected: 1031 },
  { code: "anb", name: "الأنبار", expected: 693 },
  { code: "qad", name: "الديوانية", expected: 512 },
  { code: "krk", name: "كركوك", expected: 742 },
];

// Initial display names only — the admin can rename them from the dashboard.
export const DEFAULT_CANDIDATES = [
  { id: "c1", ballot: 1, name: "بشار راضي" },
  { id: "c2", ballot: 2, name: "حيدر المؤذن" },
  { id: "c3", ballot: 3, name: "حيدر فؤاد الصائغ" },
  { id: "c4", ballot: 4, name: "لفتة فائز كاظم" },
];
