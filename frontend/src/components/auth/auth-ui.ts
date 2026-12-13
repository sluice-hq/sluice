// Shared by the public forms. Plain strings and helpers on purpose: nothing here may pull tailwind-merge, Base UI or
// icons into the sign-in bundle (public pages have a JavaScript budget, see js-budget.config.json).

export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const labelClass = 'text-sm font-medium';
export const inputClass =
  'h-11 w-full min-w-0 rounded-control border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-50 aria-invalid:border-block';
export const primaryButtonClass =
  'inline-flex h-11 w-full items-center justify-center rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50';
// Always underlined: colour alone does not mark a link inside a line of text.
export const linkClass = 'text-link underline underline-offset-4 hover:text-link-hover';
export const errorBoxClass = 'rounded-control border border-block-line bg-block-subtle px-3 py-2.5 text-sm text-block';
export const statusBoxClass = 'rounded-control border border-border-strong bg-card px-3 py-2.5 text-sm';
export const fieldErrorClass = 'text-sm text-block';

export async function responseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
