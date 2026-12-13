/**
 * Whether the project cookie has to be replaced: the session selected a project, and the cookie did not already
 * name it (it was absent, or named a project the user no longer has).
 */
export function projectCookieRepaired(selectedProjectId: string | undefined, cookieProjectId: string | undefined): boolean {
  return Boolean(selectedProjectId) && selectedProjectId !== cookieProjectId;
}
