export function isDotSegment(segment: string): boolean {
  return segment === "." || segment === "..";
}

export function pathUnder(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}
