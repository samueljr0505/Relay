# ETA CRM Data Model

The CRM models organizations and people separately from the relationships between
them. This keeps the system flexible when a person is both a searcher and an
operator, or when an investment vehicle sits between an investor and an operating
company.

This prototype is for one customer, such as Endurance. There is no workspace or
multi-tenant layer yet. The customer sees one CRM account, and all records belong
to that account implicitly.

## Core concepts

- `Organization`: an investor, search fund, operating company, holding company,
  advisor, lender, or broker.
- `Person`: a human being. Identity and profile only.
- `LifecyclePeriod`: one stretch of time a person spent in an ETA lifecycle stage
  (prospect, searcher, operator, exited operator). A person's periods are their history;
  exactly one is current.
- `SearchFund`: search-specific details for a search-fund organization.
- `OrganizationRole`: connects a person to an organization in a role that is *not*
  part of the lifecycle: investor, advisor, broker, lender, board member.
- `Investment`: records an investor organization providing capital to another
  organization.
- `OwnershipRelationship`: records an organization owning another organization.
- `Opportunity`: an acquisition target being evaluated by a search fund.

## Example

```text
Endurance (investor organization)
  -> Investment
ABC Search Fund (search-fund organization)
  -> Opportunity
Apple (operating-company organization)
  -> OwnershipRelationship after closing
Jordan Smith (person)
  -> LifecyclePeriod 1: searcher   @ ABC Search Fund   (closed)
  -> LifecyclePeriod 2: operator   @ Apple             (current)
```

## The People domain

### The rule

A person is in **exactly one lifecycle stage at a time**, and moves through the stages
over their career:

```text
  PROSPECT ──launches search──> SEARCHER ──acquires──> OPERATOR ──sells──> EXITED OPERATOR
```

That is the usual path. The full set of legal moves, including the less common ones:

| From | Allowed next stages |
| --- | --- |
| prospect | searcher, operator |
| searcher | operator, prospect (search ended without a deal) |
| operator | exited operator |
| exited operator | searcher, operator (serial entrepreneurs) |

The table lives in one place, `ALLOWED_TRANSITIONS` in
`backend/app/services/lifecycle.py`. The frontend keeps a copy in
`frontend/src/features/people/lifecycle.ts`, but only to decide which buttons to show;
the backend has the final say.

### Why a history table, not a column

Before this change, `people.lifecycle_stage` was one editable string. Changing a
searcher to an operator overwrote the value, so the CRM forgot they had ever been a
searcher, when it happened, and at which fund. The prospect score and the
search fund / operating company were also stored in separate places that could
disagree with the stage.

Now the stage is not stored on the person at all. It is the `stage` of their one
**current** row in `person_lifecycle_periods`. A transition never edits a stage in
place. It *closes* the current row and *appends* a new one. The old rows are the
history.

### `person_lifecycle_periods`

```text
id               uuid        PK
person_id        uuid        FK -> people.id  ON DELETE CASCADE
sequence         smallint    1, 2, 3 … order within this person's history
stage            enum        PROSPECT | SEARCHER | OPERATOR | EXITED_OPERATOR
organization_id  uuid NULL   FK -> organizations.id  ON DELETE RESTRICT
                             searcher: the search fund
                             operator / exited operator: the operating company
                             prospect: always NULL
prospect_score   smallint    0-5, prospects only
started_on       date NULL   real-world start date, NULL = unknown
ended_on         date NULL   real-world end date,   NULL = unknown or still current
is_current       boolean     true on exactly one row per person
note             text NULL   free-text context ("Sold to strategic buyer")
created_at       timestamptz when the row was recorded
updated_at       timestamptz
```

Example, one person's full journey:

```text
seq  stage            organization        score  started_on  ended_on    is_current
 1   PROSPECT         —                    5     —           2024-01-15  false
 2   SEARCHER         Summit Search         —    2024-01-15  2026-03-01  false
 3   OPERATOR         ABC Fire & Safety     —    2026-03-01  2031-09-30  false
 4   EXITED_OPERATOR  ABC Fire & Safety     —    2031-09-30  —           true
```

`started_on` / `ended_on` are business dates entered by people and can be unknown.
Whether a row is the present one is `is_current`, which is always known. Keeping the
two apart means a missing date can never make the CRM unsure of someone's current
stage.

### What the database guarantees

Each rule is enforced by Postgres, so no bug, script, or hand-written SQL can break it:

| Guarantee | Enforced by |
| --- | --- |
| At most one current period per person | partial unique index `uq_person_lifecycle_periods_one_current` on `(person_id) WHERE is_current` |
| No two periods share a position in the history | unique `(person_id, sequence)` |
| Prospects have no organization; every other stage has one | check `organization_matches_stage` |
| Only prospects carry a score, and it is 0-5 | check `prospect_score_only_for_prospects` |
| A period cannot end before it starts | check `ended_after_started` |
| The current period has no end date | check `current_has_no_end` |
| Deleting a person deletes their history | `ON DELETE CASCADE` |
| An organization referenced by history cannot be deleted | `ON DELETE RESTRICT` |

The service layer (`app/services/lifecycle.py`) enforces the rules that span rows or
tables, which a check constraint cannot see:

- every person has at least one period, and so always has a current stage;
- only the moves in the transition table are allowed;
- a searcher's organization really is a `search_fund`, and an operator's is an
  `operating_company`;
- a transition cannot be dated before the stage it closes began;
- concurrent transitions for one person are serialized with `SELECT … FOR UPDATE`.

### How the API writes it

| Action | Endpoint | What happens in the database (one transaction) |
| --- | --- | --- |
| Add a person | `POST /api/people` with `lifecycle` | inserts the person and their first period(s) |
| Change stage | `POST /api/people/{id}/lifecycle/transitions` | closes the current period (`is_current=false`, `ended_on=effective date`), inserts the next with `sequence + 1` |
| Undo a mistake | `POST /api/people/{id}/lifecycle/undo` | deletes the current period, reopens the previous one |
| Read history | `GET /api/people/{id}/lifecycle` | periods, oldest first |

Adding a person records what the form knows as history:

| Added as | Periods created |
| --- | --- |
| Prospect | prospect (current) |
| Searcher + fund | searcher @ fund (current) |
| Operator + company (+ optional fund) | [searcher @ fund, closed] → operator @ company (current) |
| Exited + company (+ optional fund) | [searcher @ fund, closed] → operator @ company (closed) → exited @ company (current) |

Undo is the only operation that removes history. It exists for correcting mistaken
clicks. Record real events with a transition.

### How the People page reads it

Every list query joins each person to their single current period:

```sql
FROM people
LEFT JOIN person_lifecycle_periods current_period
       ON current_period.person_id = people.id AND current_period.is_current
```

- **Tabs** (Prospects, Searchers, …) filter on `current_period.stage`. A person
  appears in exactly one stage tab.
- **Tab counts** are `GROUP BY current_period.stage`, served by the partial index
  `ix_person_lifecycle_periods_current_stage`.
- **Sort by stage** uses the native enum, which Postgres orders by declaration:
  prospect → searcher → operator → exited operator.
- **Search Fund / Operating Co columns** show the organization of the person's most
  recent searcher / operator period. So an operator still shows the fund that
  acquired their company.
- The **Investors** tab is not a lifecycle stage. It lists people with an `investor`
  row in `organization_roles`.

API responses still include `lifecycle_stage` and `prospect_score` on each person,
filled in from the current period for convenience, plus the full `lifecycle` array.

### Relationships

```text
   people 1 ─────── N person_lifecycle_periods N ─────── 0..1 organizations
     │                (exactly 1 is_current)                    │ 1
     │                                                          │ 0..1
     │                                                      search_funds
     │
     └── 1 ─────── N organization_roles N ─────── 1 organizations
                   (investor, advisor, broker, lender — not lifecycle)
```

### Not changed yet

These columns on `people` are out of scope for this change and still need their own
design pass:

- `endurance_backed` describes an investment, not a person. Derive it from `Investment`.
- `endurance_leads` (JSONB names) should become assignments to a `users` table.
- `mba_school`, `undergrad_school`, `graduation_year` should become `schools` +
  `person_education` so "Top 10 MBA" is a query, not string matching.
- `lead_source` is free text and should become a lookup table.
- Transitions do not record *who* made them, because there is no `users` table yet.
  Add `created_by -> users.id` to `person_lifecycle_periods` once there is one.

## Modeling decisions

- Searchers and operators are roles held by people, not separate entity types.
- Parent companies are represented by `Organization.parent_organization_id` and
  can also be represented with a dated `OwnershipRelationship` when ownership
  percentages and history matter.
- An opportunity is separate from ownership because a target is not owned until
  a transaction closes.
- ETA financial concepts such as purchase price, EBITDA, SDE, and purchase
  multiple live on an opportunity while it is being evaluated.
- AI automation and suggestions should consume CRM events later; they should not
  be mixed into the core organization and ownership tables.- A person is in exactly one lifecycle stage at a time. The stage is derived from
  their current `person_lifecycle_periods` row, never stored on `people`.
- Stage changes are commands (`POST …/transitions`) that append history, not
  field updates, because time-in-stage and "what fund were they at" are
  reporting requirements a mutable column cannot answer.
- Searcher and operator are lifecycle stages, not `organization_roles`. The API
  rejects them in `roles` so the two can never disagree.

## Migration

Alembic revision `7b3e41c9a2d5_person_lifecycle_periods` makes the change:

1. Creates the `lifecyclestage` enum and `person_lifecycle_periods` with all
   constraints and indexes.
2. Backfills one history per person from the legacy `people.lifecycle_stage` /
   `prospect_score` and their searcher/operator `organization_roles`, keeping those
   roles' dates. A non-prospect who had a legacy score gets a leading, closed
   prospect period so the score is not lost.
3. Deletes the searcher/operator `organization_roles` it consumed.
4. Drops `people.lifecycle_stage` and `people.prospect_score`.

It is all-or-nothing. If any person cannot be mapped (a searcher with no search fund
role, an operator with no company role, or a legacy stage such as `investor`), the
migration stops, prints those people, and leaves the database untouched. Fix them
and rerun. `alembic downgrade -1` restores the old columns and roles from the
history.
