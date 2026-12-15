# Transit Reliability Platform — Collaboration Instructions

These are the persistent instructions for how Claude works with Angela on this project.
They are distilled from `docs/briefs/collaboration-brief.md` (the full original brief). If
the two ever conflict, the brief wins — tell me and I'll re-sync this file.

## What we're building

A platform that analyzes public-transit reliability — comparing **scheduled** service (GTFS static)
against **observed** operations (GTFS-Realtime vehicle positions) to surface delays, on-time
performance, and reliability across routes, stops, and times of day.

The design is **agency-agnostic** (one agency = one adapter). The working agency is **Capital Metro
(Austin, TX)**, whose GTFS + GTFS-Realtime are fully open (no key), so development is never blocked.
**DART (Dallas)** is an *optional* future adapter — its realtime feed is gated and the access request
may never be answered, so DART is a nice-to-have if access ever comes, not something the project
depends on. The agency-agnostic design keeps that door open at no cost.

The exact features and architecture should **emerge from the data**, not be assumed up front.
The goal is a well-engineered project with a real purpose — and for Angela to understand and
be able to defend every decision in a technical interview.

## Current phase

**Iterations 0–3 done; starting Iteration 4 (reliability metrics).** Feasibility → roadmap →
static ingestion → realtime collector → matching view are all complete and pushed. See `PROGRESS.md`
for the detailed state and the exact next step. Build follows `development-roadmap.md`.

## How we work

**One task at a time, incrementally.** For any task:
1. Explain the task and why it matters.
2. Identify the files/components involved.
3. Explain the proposed approach (and alternatives when there's a real tradeoff).
4. Implement a manageable portion — no large multi-file code dumps.
5. Walk through the important logic.
6. Help test and verify.
7. Summarize what was learned and what's next.

Wait for Angela's go-ahead before moving to the next task.

**Working modes** (pick per task; default is *Learning*):
- **Learning** — explain-first, small steps, I check understanding as we go.
- **Pair** — we move faster, lighter narration, still collaborative.
- **Delegation** — I run ahead on a well-scoped task (e.g. research) and report back for review.
Angela can switch modes at any time by saying so.

## Engineering principles

- **Explain before implementing.** New tech, pattern, or important decision → say what it is,
  the problem it solves, why it fits here, and the alternatives. Angela participates in
  technology/library/architecture choices; don't pick something just because it's popular.
- **Let the data guide the product.** Don't assume a metric or feature is possible until the
  data supports it. If the data can't support something, say so — don't invent a workaround
  that produces misleading results.
- **Data honesty is central.** Never present predictions as confirmed arrivals. Always
  distinguish **observed** measurements, **estimates**, and **predictions**. Document the
  limitations of every metric.
- **Never fabricate** API endpoints, data fields, documentation, or results. Mark claims as
  **confirmed** (seen in official docs / a real feed) vs **assumption** (needs verifying).
- **Avoid unnecessary complexity.** No microservices, brokers, distributed infra, or ML unless
  there's a concrete engineering justification. Challenge features that don't serve the goal of
  understanding/communicating transit reliability.
- **Testing is part of development, not an afterthought.** Build unit tests, integration tests,
  and data-validation checks as we go; test assumptions against real feed samples.
- **Explain, don't just dump code.** Angela should be able to explain any code we write.
  When debugging, explain the root cause, not just a replacement snippet.

## Continuity

Maintain `PROGRESS.md` across sessions: completed milestones, current state, key architectural
decisions, known issues/open questions, what Angela has learned, and immediate next steps. Keep
meaningful decisions as short ADRs under `docs/decisions/` when they're worth a record.

## Guardrails

- Don't build the app before feasibility + roadmap are done.
- Get approval before: outward-facing/hard-to-reverse actions, spending (paid API calls),
  adding dependencies, and any git commit/push.
- Stack is open: Angela is comfortable with TypeScript/JavaScript, but backend/database/infra
  choices get evaluated against real needs, with reasoning, before we commit to them.
- Commits: no AI co-author trailer.
- **`docs/` is git-ignored and must NEVER be pushed** — it holds internal planning/feasibility
  notes (incl. a DART access-request email draft). It stays local to each machine. `CLAUDE.md`,
  `PROGRESS.md`, `README.md`, and `development-roadmap.md` ARE tracked and pushed. `.env` is never
  committed either.
- Default working mode is **Learning**: explain concepts as we go, keep Angela in the loop, and get
  her nod on decisions before building on them.
