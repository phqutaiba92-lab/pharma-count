import { syncPharmacies } from "../../lib/pharmacies.mjs";
export default async () => { await syncPharmacies(); };
export const config = { schedule: "17 */6 * * *" };
