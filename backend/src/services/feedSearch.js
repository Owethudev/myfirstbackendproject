const MAX_SEARCH_LENGTH = 80;

export function buildFeedSearch(value, fields) {
  if (value === undefined) return {};
  if (typeof value !== "string" || value.length > MAX_SEARCH_LENGTH) return null;
  const term = value.trim();
  if (!term) return {};
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  return { $or: fields.map((field) => ({ [field]: pattern })) };
}
