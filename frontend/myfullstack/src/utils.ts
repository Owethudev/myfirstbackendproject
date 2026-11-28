export const getCoverStyle = (name: string): { background: string } => {
  const base = (name.charCodeAt(0) + name.length * 17) % 360;

  return {
    background: `linear-gradient(135deg, hsl(${base} 85% 94%), hsl(${(base + 42) % 360} 80% 72%))`,
  };
};

export const getSafeExternalUrl = (value: string | null | undefined): string | null => {
  if (!value?.trim()) return null;

  try {
    const url = new URL(value.trim());
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
};
