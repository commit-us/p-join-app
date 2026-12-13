const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
export const avatarPathPattern = new RegExp(`^/uploads/users/${UUID}/avatars/${UUID}\\.webp$`, "i");

export function avatarImageSrc(source) {
  const url = URL.parse(source);
  return url && ["http:", "https:"].includes(url.protocol) && avatarPathPattern.test(url.pathname)
    ? url.pathname
    : source;
}
