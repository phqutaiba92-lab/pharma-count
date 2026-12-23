import { fileResponse } from "../../lib/content.mjs";
export default (req) => fileResponse(new URL(req.url).pathname.split("/").pop());
export const config = { path: "/files/*", method: ["GET", "HEAD"] };
