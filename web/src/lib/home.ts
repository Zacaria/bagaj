// Where "/" sends a visitor. Signed-out visitors and signed-in visitors without `?next=` stay on it
// (null). A signed-in visitor coming back from sign-in/OAuth with `?next=` goes there, or to
// /skills when `next` is not a same-site path. A self-hosted copy has no landing: a signed-in
// visitor always leaves "/".
export function homeRedirect(signedIn: boolean, search: string, selfHosted = false): string | null {
  const next = new URLSearchParams(search).get("next");
  if (!signedIn || (!selfHosted && next === null)) return null;
  return safeNext(next);
}
export function safeNext(next: string | null): string {
  return next?.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")
    ? next
    : "/skills";
}
