const PUBLIC_PAGES = new Set(["/", "/about", "/contact"]);
const PUBLIC_PRESENTATION_PREFIX = "/evaluation/presentation";

export type MiddlewareAccess = "public" | "api" | "protected";
export type MiddlewareAction =
  | "continue"
  | "api_unauthorized"
  | "redirect_login";

export function classifyMiddlewareAccess(pathname: string): MiddlewareAccess {
  if (
    PUBLIC_PAGES.has(pathname) ||
    pathname === PUBLIC_PRESENTATION_PREFIX ||
    pathname.startsWith(`${PUBLIC_PRESENTATION_PREFIX}/`) ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/")
  ) {
    return "public";
  }

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return "api";
  }

  return "protected";
}

export function decideMiddlewareAction(
  pathname: string,
  isAuthenticated: boolean
): MiddlewareAction {
  if (isAuthenticated) return "continue";

  const access = classifyMiddlewareAccess(pathname);
  if (access === "public") return "continue";
  if (access === "api") return "api_unauthorized";
  return "redirect_login";
}
