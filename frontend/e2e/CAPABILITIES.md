# Dashboard capabilities and their browser coverage

Every user-facing capability of every page under `frontend/src/app`, with the Playwright spec and test that
covers it. A dash in the last column marks a capability with no browser test. The "Gap" column says why.

Spec files are in this folder. "golden" is `golden-path.spec.ts` (one long journey; its steps are described
rather than named). Every console spec signs in as the shared user that `auth.setup.ts` seeds once (a project,
four enabled processor releases, one published pipeline, one uploaded PNG and one completed run). Specs that
need a state the seed cannot provide (empty project, failures, long lists, in-progress runs) mock the dashboard
API responses for that page only. The overview and the three list pages load their first data on the server, which a mock cannot see, so those specs call `skipServerPrefetch` (support/prefetch.ts) before the first visit.

Coverage that applies to every route: `routes.spec.ts` loads each route, requires exactly one `h1` (or the
count pinned in `a11y-baseline.json`), no page errors, no unexpected console errors, and no axe violation that
is not in the baseline. It also records LCP and CLS to `test-results/web-vitals.json` (report only). Signed
out, every console route must end on `/login`.

`redirects.spec.ts` covers the old URLs: each of `/jobs`, `/jobs/<id>`, `/assets`, `/assets/<id>`, `/assets/upload`,
`/governance`, `/pipelines` and `/quick-start`, with query strings, answers 308 with the new location.

## Public pages

### `/` (landing)

| Capability | Spec | Test |
| --- | --- | --- |
| Headline, decision path and calls to action render | public-auth-states | presents the product and links to sign in and sign up |
| "Create a project" opens sign-up | public-auth-states | "Create a project" opens sign-up |
| "Sign in" opens the sign-in page | public-auth-states | "Sign in" opens the sign-in page |
| "Create a project" opens sign-up from the landing page | golden | landing step |
| Route smoke, one h1, axe | routes | `/` loads, has one h1, no errors, passes the accessibility baseline |

### `/login`

| Capability | Spec | Test |
| --- | --- | --- |
| Field validation before anything is sent | public-auth-states | validates before sending anything |
| Show and hide password | public-auth-states | shows and hides the password |
| Links to sign-up and password recovery | public-auth-states | links to account creation and password recovery |
| Server rejections (bad credentials, rate limit, verification required) reported | public-auth-states | reports ... (one test per response) |
| Network failure reported | public-auth-states | reports a network failure |
| Wrong password, then the right one, opens the overview | shell | signing in with the seeded account opens the overview, and a wrong password does not |
| Sign in after sign-up | golden | sign-in step |
| Signed-in visitor is redirected away from the form | - | Gap: not tested, it would spend one of the 10 logins per 15 minutes the API allows per client address |

### `/signup`

| Capability | Spec | Test |
| --- | --- | --- |
| Per-field validation | public-auth-states | validates each field |
| A field error clears as soon as the field is edited | public-auth-states | clears a field error as soon as the field is edited |
| Server rejections reported (duplicate email, weak password, rate limit) | public-auth-states | reports ... (one test per response) |
| Trimmed fields are sent, then the user continues to verification | public-auth-states | sends the trimmed fields and continues to verification |
| Show and hide password | golden | sign-up step |
| Real account creation | golden, auth.setup | the only two real sign-ups (the API allows 5 per 15 minutes) |

### `/verify-email`

| Capability | Spec | Test |
| --- | --- | --- |
| No address in the URL: empty form, no confirmation | public-auth-states | without an email shows an empty form and no confirmation message |
| Invalid address rejected without a request | public-auth-states | rejects an invalid address without calling the API |
| Address prefilled from sign-up; "send another link" | public-auth-states | prefills the address from the sign-up redirect and can send another link |
| Rate limit with and without Retry-After | public-auth-states | tells the user how long to wait when rate limited; says to wait when rate limited without a Retry-After header |
| Failed send reported | public-auth-states | reports a failed send |
| Verification requested after sign-up | golden | verification step |
| Signed-in address prefilled, and a way to sign out | - | Gap: needs a signed-in account that still requires verification; the local stack runs with verification off. Unit-tested in `src/app/(auth)/verify-email/page.test.tsx` |

### `/verify-email/confirm`

| Capability | Spec | Test |
| --- | --- | --- |
| Link without a token is reported as incomplete and cannot be submitted | public-auth-states | a link without a token is reported as incomplete and cannot be submitted |
| Invalid or expired token (400, 404, 410) offers a new link and the button stays usable | public-auth-states | an invalid or expired token (400/404/410) offers a new link and keeps the button usable |
| Token is posted from the link and success is shown | public-auth-states | posts the token from the link |
| Rate limit, outage and network failure reported differently | public-auth-states | reports a rate limit, an outage and a network failure differently |
| Link back to sign in | public-auth-states | links back to sign in |
| Real token from an email | - | Gap: the local stack keeps verification links in the API's memory only and runs with verified email not required, so no real link can be obtained. Responses are mocked, as in golden. |

### `/forgot-password`

| Capability | Spec | Test |
| --- | --- | --- |
| Invalid address rejected | golden | forgot-password step |
| Neutral confirmation for any address ("If an account exists") | golden | forgot-password step |
| Rate limit with and without Retry-After | public-auth-states | reports rate limits with and without a Retry-After header |
| Failed request does not claim success | public-auth-states | reports a failed request and does not claim success |

### `/reset-password`

| Capability | Spec | Test |
| --- | --- | --- |
| Link without a token is reported as incomplete | public-auth-states | a link without a token is reported as incomplete and cannot be submitted |
| Password length 12 to 128 enforced | public-auth-states | rejects a password outside 12 to 128 characters |
| Mismatched confirmation rejected | golden | reset step |
| Invalid or expired token reported | golden | reset step |
| Token and new password posted, then sign-in offered | public-auth-states | posts the token and new password, then offers sign in |
| Rate limit, outage and network failure | public-auth-states | reports a rate limit, an outage and a network failure |
| Show and hide each password field independently | public-auth-states | shows and hides both password fields independently |

## Console shell (every page below `/app`, `/media`, `/runs`, ...)

| Capability | Spec | Test |
| --- | --- | --- |
| Rail reaches all eight pages, each with exactly one `h1` | shell | the sidebar reaches every console page |
| The brand link goes to the overview | shell | the brand link goes to the overview |
| Rail collapses to icons, remembers it across a reload, expands again | shell | the rail collapses to icons, remembers that across a reload, and expands again |
| Header has the palette trigger and the theme switch | shell | the header has the palette trigger and the theme switch |
| Mobile menu opens, reaches pages and closes | shell | the mobile menu reaches pages and closes after choosing one |
| Skip link becomes visible on focus | golden | skip link step |
| Rail shows account and role in the selected project | shell | the session panel shows the account and the role in the selected project |
| Project switching reloads the data for that project | shell | switching project reloads the data for that project, and back again |
| A failed project switch keeps the current project | shell | a failed project switch keeps the current project and says so |
| Switch confirmation message | golden | project switch step |
| Sign out (from the account menu) clears the cookies and protects the console | shell | signing out clears the session cookies and protects the console |
| A failed sign-out keeps the session | shell | a failed sign-out keeps the session and says so |
| Signed-out visitors cannot use the session API or the proxy | shell | the dashboard session API and proxy refuse anonymous calls |
| Signed-out console routes end on sign-in | routes | `<route>` ends on the sign-in page |

## `/app` (overview)

| Capability | Spec | Test |
| --- | --- | --- |
| Five headline numbers | overview | shows the five headline numbers for the selected project |
| Each count opens the list it counts | overview | each count opens the list it counts |
| Recent media, recent runs, system health and "View all" links | overview | lists recent media, recent runs and service health, each list with a "View all" link |
| First-run checklist and its links | overview | the first-run checklist reflects what the project has done and links to each step |
| Checklist hidden once everything is done | overview | the checklist disappears once a key, a pipeline and a run all exist |
| Checklist for a brand-new project | golden | first overview step |
| Empty tables | overview | a project with no data shows empty tables |
| Failed load | overview | reports a failed dashboard load |
| Health indicator colours and latency units | - | Gap: not asserted beyond the list being present |

## `/media` (was `/assets`)

| Capability | Spec | Test |
| --- | --- | --- |
| List with facts and link to detail | assets | lists the uploaded media with its facts and links to its detail page |
| Filename search with applied-filter chip and clear | assets | the filename search narrows the list, shows the applied filter, and can be cleared |
| Status and media-family filters, kept across a reload | assets | status and media-family filters apply together and survive a reload |
| Date range validation | assets | rejects a date range that ends before it starts |
| First-use empty state | assets | shows the first-use empty state when the project has no media |
| Failed load and reset | assets | reports a failed load and offers a reset |
| "Test a pipeline" button | assets | "Test a pipeline" opens the upload page |
| Previous and Next paging | assets | pages through a long list with Previous and Next |
| Sorting | - | Gap: the page has no sort control |

## `/media/[id]`

| Capability | Spec | Test |
| --- | --- | --- |
| Facts, preview, download and empty lineage for a source asset | assets | shows the source asset: facts, preview, download and empty lineage |
| Downloaded file is the uploaded image | assets | the downloaded file is the uploaded image |
| An output asset links back to its run | assets | an output asset links back to the run that produced it |
| Back to Assets | assets | "Back to Assets" returns to the list |
| Pending upload has no preview or download | assets | a pending upload has no preview or download yet |
| Unknown asset | assets | an unknown asset reports an error and still offers the way back |
| Preview of non-image media (video, audio, document) | - | Gap: the seed has only images |
| Output asset preview from a run | golden | outputs step |

## `/media/upload` ("Test a pipeline")

| Capability | Spec | Test |
| --- | --- | --- |
| Starting state: nothing selected, file chooser disabled, published pipelines listed | upload | starts with nothing selected and explains what to do first |
| "Back to Assets" | upload | starts with nothing selected and explains what to do first |
| Pipeline limits note, empty file rejected, file shown and removable | upload | choosing a pipeline shows its limits, and a chosen file can be checked and removed |
| Failed upload-URL request names the phase; "Start over" | upload | a failed upload-URL request names the failed phase, and "Start over" clears it |
| A failed transfer retries from the transfer phase; "Test another file" | upload | a failed transfer is retried from the transfer phase, without asking for a new upload URL |
| Successful run and "View run" | upload | the run created by an upload opens from the confirmation |
| Incompatible file, malformed contract, pipeline ordering across projects | golden | upload steps |
| Drag and drop of a file | - | Gap: Playwright can set files on the input but the drop target is not exercised |
| File over the size limit | - | Gap: would need a file larger than the pipeline limit |

## `/runs` (was `/jobs`)

| Capability | Spec | Test |
| --- | --- | --- |
| List with pipeline, input asset and terminal summary | runs | lists the completed run with its pipeline, input asset and terminal summary |
| Status and pipeline filters, kept in the URL, reset | runs | filters by status and pipeline slug, keeps them in the URL, and resets |
| Every status offered | runs | offers every run status in the status filter |
| First-use empty state with a way to upload | runs | shows the first-use empty state and a way to upload |
| Failed load | runs | reports a failed load |
| Previous and Next paging | runs | pages through a long list with Previous and Next |

## `/runs/[id]` (run detail)

| Capability | Spec | Test |
| --- | --- | --- |
| Identity, metrics, steps, attempts, output and governance | runs | shows the finished run: identity, metrics, steps, attempts, output and governance |
| Download link serves the output | runs | the download link serves the WebP output |
| "Back to Runs" keeps the filters | runs | "Back to Runs" keeps the filters the user came from |
| Unknown run | runs | an unknown run reports an error and still offers the way back |
| Live event stream updates an in-progress run | runs | an in-progress run opens the live event stream and shows the final status |
| Finished run opens no stream | runs | a finished run does not open an event stream |
| Failed run shows its error and permanent-failure attempt | runs | a failed run shows its error and permanent-failure attempt |
| Retried attempts, DLQ and cancelled states | - | Gap: only completed and failed (mocked) are shown |
| Step details and outputs after a real upload | golden | run steps |

## `/policies` (was `/pipelines`)

| Capability | Spec | Test |
| --- | --- | --- |
| Blank editor, starter templates, Validate and Publish disabled | pipelines | opens on a blank pipeline with starter templates for the enabled processors |
| Template applied to an empty pipeline, then move up, move down, remove step, add ordered step | pipelines | a template can be applied to an empty pipeline without confirmation, then steps edited in the form |
| Template confirmation dialog (keep, replace) | golden | template steps |
| Processor release facts shown, incompatible predecessor warned (alert in the step; the flow strip also flags it) | pipelines | the selected processor shows its contract and warns when the previous output is incompatible |
| JSON and Form views edit one definition; invalid JSON blocks the switch | pipelines | the JSON editor and the form edit the same definition, and bad JSON blocks the switch back |
| Step whose release is not enabled is flagged | pipelines | a step whose release is not enabled for the project is flagged and cannot be published |
| Published pipeline opens read-only with its version history list (version, state, stable) | pipelines | an existing published pipeline opens read-only with its version history and no draft to publish |
| Validate reports problems by path; Publish stays disabled until a later validation passes | pipelines | validating a draft with an invalid configuration reports the problems by path, and Publish stays disabled until it validates again |
| Slug derived from the name and editable; conflicting save is reported and keeps the draft | pipelines | a new pipeline derives its slug from its name, the slug stays editable, and a conflicting save is reported without discarding the draft |
| Slug steps aside for one already in use | pipelines | the slug of a new pipeline steps aside for one that already exists |
| "New pipeline" resets the editor | pipelines | "New pipeline" resets the editor after a pipeline was opened |
| Search and state filter | pipelines | the search and state filters list the matching pipelines and report no match |
| Arrive from Processors | pipelines | the processor picker opens from the Processors link for the selected release |
| Save, validate, confirm and publish a real pipeline; processor picker; slider and number inputs | golden | pipeline steps |
| Empty catalog prompt ("Enable a processor to start building"); catalog failure | golden | pipeline steps |
| Creating a new version of a published pipeline | - | Gap: the page offers no way to edit a published pipeline, only to open it read-only |

## `/processors`

| Capability | Spec | Test |
| --- | --- | --- |
| Every processor with its essentials upfront (accepts, produces, enabled) and contract, budgets, config, step example and release notes under Details | processors | shows every processor with the essentials upfront and the rest under Details |
| Category filter, applied-filter chip, shareable URL | processors | the category filter narrows the market, shows a chip, and is shareable by URL |
| Accepted-input filter | processors | the accepted-input filter keeps only processors that accept that type |
| Search and category combine; reset | processors | search and category combine and reset together |
| Sort | processors | sorting by name orders the processors alphabetically within each category group |
| "Copy step JSON" and clipboard unavailable | processors | "Copy step JSON" puts a ready-to-paste pipeline step on the clipboard; "Copy step JSON" explains when the clipboard is unavailable |
| Cancel "Disable" | processors | cancelling "Disable" leaves the release enabled |
| Rejected enable | processors | an enable that the API rejects is reported and the release stays disabled |
| Empty catalog | processors | lists an empty catalog plainly |
| Enable, "Use in pipeline", disable with confirmation, search by output type | golden | market steps |
| Failed catalog load | golden | catalog failure step |

## `/decisions` (was `/governance`)

| Capability | Spec | Test |
| --- | --- | --- |
| Governed runs with decision, provider and pipeline | governance | lists governed runs with their decision, provider and pipeline |
| Decision filter (allowed, in review, blocked) as a removable chip | governance | the decision filter offers allowed, in review and blocked and applies as a removable chip |
| Removing one chip keeps the others | governance | removing one chip keeps the other filters |
| Date range validation | governance | rejects a date range that ends before it starts |
| Decision links to its run and back with the same filters | governance | a decision links to its run and the run links back with the same filters |
| First-use empty state | governance | shows the first-use empty state, explaining how a decision is recorded |
| Page past the end | governance | an empty page beyond the end offers a way back to the first page |
| Failed load | governance | reports a failed load and offers a reset |
| Previous and Next paging | governance | pages through a long list with Previous and Next |
| BLOCK and REVIEW decisions from real content | - | Gap: the content-safety provider in the local stack allows the sample image, so non-ALLOW rows come from mocked responses |

## `/developers` (was `/quick-start`)

| Capability | Spec | Test |
| --- | --- | --- |
| Selected project, published pipeline and public API address | overview | shows the selected project, the published pipeline and the public API address |
| cURL, JavaScript and Python examples | overview | offers cURL, JavaScript and Python examples that mention the project pipeline |
| Copy example and its confirmation, cleared on tab switch | overview | switching language clears the previous copy confirmation |
| OpenAPI link | overview | links to the OpenAPI document served through the dashboard session |
| Failed context load | overview | reports a context that could not be loaded |
| No-pipeline note, copy confirmation and failure, tab semantics | golden | quick start steps |

## `/settings`

| Capability | Spec | Test |
| --- | --- | --- |
| Projects with the caller role; the selected one marked | settings | lists the projects with the caller role and marks the selected one |
| Creating a project selects it | settings | creating a project selects it and clears the form |
| Required names | settings | a project name and a key name are required |
| A new key is shown once, listed as never used, gone after leaving | settings | a created key is shown once, listed as never used, and gone after leaving the page |
| A key works until revoked | settings | a key works against the public API until it is revoked |
| Failed requests reported | settings | a failed project or key request is reported without losing the page |
| Copy key and the clipboard fallback | golden | key steps |
| Inviting members and changing roles | - | Gap: the page has none |

## Route handlers that users reach through the dashboard

| Capability | Spec | Test |
| --- | --- | --- |
| `/api/session` (current session, refused when anonymous) | shell | the dashboard session API and proxy refuse anonymous calls |
| `/api/session/login`, `/signup`, `/logout`, `/project` | shell, golden, auth.setup | sign-in, sign-up, sign-out and project switch tests above |
| `/api/session/recovery`, `/reset`, `/verification/request`, `/verification/confirm` | public-auth-states, golden | the forgot-password, reset-password, verify-email and confirm tests above (responses mocked) |
| `/api/backend/*` proxy (CSRF header required, session cookie stays HttpOnly) | shell, settings, upload, auth.setup | refuses anonymous calls; used by every console spec |
| `/api/downloads/assets/[id]` | assets, runs | the downloaded file is the uploaded image; the download link serves the WebP output |
| CSRF mismatch is rejected by the proxy | - | Gap: unit-tested in `src/lib/csrf*.test.ts` and `src/lib/server-session.test.ts`, not in the browser |

## Known application gaps found while writing these tests

These are facts about the current UI. The tests describe what exists and do not change it.

- Every console and public page now has exactly one `h1` (PR 1.2 fixed `/media`, `/media/[id]`, `/media/upload`,
  `/runs` and `/runs/[id]`), so `a11y-baseline.json` pins no `h1` counts.
- axe violations recorded in `a11y-baseline.json` are accepted as the current state; the check fails only on
  new ones.
