import { createError, createResult } from "../utils/controllerResponse.js";
import { findAuditLogs } from "../repositories/audit.repository.js";

const getAuditLogs = async (query = {}) => {
  const filter = {};
  const { limit = 100, userId, role, method, path } = query;
  const allowedFormats = [
    [userId, /^[a-f0-9]{24}$/i],
    [role, /^(user|admin|guest)$/],
    [method, /^[A-Za-z]{1,16}$/],
    [path, /^\/[^\r\n]{0,2047}$/],
  ];
  if (allowedFormats.some(([value, format]) =>
    value !== undefined && (typeof value !== "string" || !format.test(value)),
  ) || (typeof limit !== "string" && typeof limit !== "number") || !/^\d{1,10}$/.test(String(limit))) {
    throw createError(400, "Invalid audit log filters.");
  }

  if (userId) filter.userId = userId;
  if (role) filter.role = role;
  if (method) filter.method = method;
  if (path) filter.path = path;

  const data = await findAuditLogs({ query: filter, limit });

  return createResult(200, { success: true, data });
};

export { getAuditLogs };
export default { getAuditLogs };