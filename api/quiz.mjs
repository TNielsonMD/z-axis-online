import { handleApi } from "../server/api.mjs";

export default async function handler(req, res) {
  if (!(await handleApi(req, res))) {
    res.statusCode = 404;
    res.end();
  }
}
