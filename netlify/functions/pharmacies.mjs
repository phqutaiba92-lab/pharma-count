import { pharmaciesResponse } from "../../lib/pharmacies.mjs";
export default pharmaciesResponse;
export const config = {
  path: "/data/pharmacies.json",
  method: "GET",
  // generous: many people in Iraq share one mobile IP address
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
