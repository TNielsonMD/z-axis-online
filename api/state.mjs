// Vercel serverless function for /api/state. Same code as the local server (server/api.mjs).
import { handleApi } from "../server/api.mjs";

export default async function handler(req, res) {
  if (!(await handleApi(req, res))) {
    res.statusCode = 404;
    res.end();
  }
}
