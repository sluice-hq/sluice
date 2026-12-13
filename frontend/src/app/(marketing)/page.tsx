import Link from 'next/link';
import { SluiceBrand } from '@/components/brand/SluiceBrand';
import { DecisionPath } from '@/components/domain/DecisionPath';
import { exampleAllowedPath } from '@/components/domain/example-paths';
import { buttonVariants } from '@/components/ui/button-variants';

// A server component with no client children: the page ships the framework runtime and nothing else.
const facts = [
  { title: 'Policies', detail: 'Versioned steps, published under an alias such as stable.' },
  { title: 'Decisions', detail: 'Every allow, review and block is recorded and searchable.' },
  { title: 'Webhooks', detail: 'A signed callback when a run ends.' },
] as const;

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <SluiceBrand href="/" size="medium" />
        <nav aria-label="Site" className="flex items-center gap-2">
          <Link href="/login" className={buttonVariants({ variant: 'ghost' })}>Sign in</Link>
          <Link href="/signup" className={buttonVariants()}>Create a project</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-12 pt-16 sm:px-8 sm:pt-24">
          <h1 className="max-w-[14ch] text-[clamp(2.5rem,7vw,4.25rem)] font-extrabold leading-[1.02] tracking-tight">Image moderation for apps with uploads.</h1>
          <div className="mt-8">
            <Link href="/signup" className={buttonVariants({ size: 'lg' })}>Create a project</Link>
          </div>
        </section>

        <section aria-label="How an image is decided" className="mx-auto max-w-6xl px-5 pb-20 sm:px-8 sm:pb-24">
          <div className="rounded-panel border border-border bg-card px-6 py-8 sm:px-8">
            <DecisionPath gates={exampleAllowedPath} showMetrics label="Example decision path" />
          </div>
        </section>

        <section className="border-y border-border bg-card">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 sm:px-8 md:grid-cols-3 md:gap-10">
            {facts.map((fact) => (
              <div key={fact.title}>
                <h2 className="text-lg font-bold">{fact.title}</h2>
                <p className="mt-2 text-base text-muted-foreground">{fact.detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl items-center gap-8 px-5 py-16 sm:px-8 sm:py-20 md:grid-cols-2 md:gap-10">
          <h2 className="text-3xl font-extrabold tracking-tight">Upload, then run.</h2>
          <pre tabIndex={0} className="overflow-x-auto rounded-container border border-border-strong bg-[#1e1f21] px-6 py-5 text-sm leading-7 text-[#ececea]">
{`POST /api/v1/uploads
POST /api/v1/uploads/{assetId}/complete
POST /api/v1/runs
{ "pipeline": "listing-photos", "alias": "stable",
  "inputAssetId": "{assetId}" }

{ "status": "COMPLETED",
  "governance": {
    "decision": "`}<span className="text-[#ef6b7e]">BLOCK</span>{`",
    "provider": "azure-content-safety",
    "categoryScores": { "Sexual": 4, "Hate": 0,
      "SelfHarm": 0, "Violence": 0 },
    "reasonCodes": ["sexual_severity_4"] } }`}
          </pre>
        </section>
      </main>
    </div>
  );
}
