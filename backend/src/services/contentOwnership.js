const getContentAuthor = (principal) => {
  if (
    !principal ||
    !["user", "admin"].includes(principal.role) ||
    typeof principal.username !== "string" ||
    !principal.username.trim()
  ) {
    return null;
  }

  return principal.username.trim();
};

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const getContentOwnerId = (principal) => {
  const id = typeof principal?.id === "string" ? principal.id : "";
  return getContentAuthor(principal) && OBJECT_ID.test(id) ? id.toLowerCase() : null;
};

const hasBoundOwner = (content) => content?.ownerId != null;

const isContentOwner = (principal, content) => {
  const ownerId = getContentOwnerId(principal);
  return Boolean(ownerId && hasBoundOwner(content) && String(content.ownerId).toLowerCase() === ownerId);
};

const contentWriteFilter = (principal, content) => {
  if (principal?.role === "admin" && getContentOwnerId(principal)) return {};
  if (!isContentOwner(principal, content)) return null;
  return { ownerId: getContentOwnerId(principal) };
};

const withContentCapability = (item, principal, content) => getContentOwnerId(principal)
  ? { ...item, canManage: isContentOwner(principal, content) }
  : item;

const pickPostContentUpdates = (payload = {}) => {
  const updates = {};
  for (const field of ["name", "description", "portfolio"]) {
    if (Object.hasOwn(payload, field)) {
      updates[field] = payload[field];
    }
  }

  return updates;
};

export { contentWriteFilter, getContentAuthor, getContentOwnerId, isContentOwner, pickPostContentUpdates, withContentCapability };
