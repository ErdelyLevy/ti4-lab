/** Vite supplies the public base to both the browser and the SSR bundle. */
export function appPath(path: string) {
  const base = import.meta.env?.BASE_URL ?? "/";
  return `${base}${path.replace(/^\//, "")}`;
}
