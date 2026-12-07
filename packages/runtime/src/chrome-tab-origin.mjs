export function chromeTabOrigin(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return null;
  return url.origin;
}
