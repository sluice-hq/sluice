// Navigate with a full page load. Used whenever the sign-in state changes: a client-side navigation would reuse
// console routes prefetched while signed out (each a cached redirect to /login) and keep the previous user's queries.
export function navigateWithReload(url: string): void {
  window.location.replace(url);
}
