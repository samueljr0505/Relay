# ETA CRM Data Model

The CRM models organizations and people separately from the relationships between
them. This keeps the system flexible when a person is both a searcher and an
operator, or when an investment vehicle sits between an investor and an operating
company.

Every customer (a search fund investor such as Endurance) is a **workspace**. Every
table below belongs to one workspace through `workspace_id`, and row-level security
keeps workspaces from seeing or referencing each other's rows. Nothing is shared
between customers: the same searcher in two customers' CRMs is two separate records.
See [multi-tenancy.md](multi-tenancy.md).

## Core concepts

- `Organization`: an investor, search fund, operating company, holding company,
  advisor, lender, or broker.
- `Person`: a human being. Identity and contact details only. Everything that repeats or
  has its own attributes (schools, jobs, leads, interactions) is a child table.
- `LifecyclePeriod`: one stretch of time a person spent in an ETA lifecycle stage
  (prospect, searcher, operator, exited operator). A person's periods are their history;
  exactly one is current.
- `SearchFund`: search-specific details for a search-fund organization: type, phase,
  dates, GAP flag, and Endurance's commitment status. What the fund is targeting is in
  child tables. Every search-fund organization has exactly one of these rows.
- `OrganizationRole`: connects a person to an organization in a side affiliation that is
  *not* part of the lifecycle: investor, advisor, board member, broker, lender. Searcher
  and operator are lifecycle stages, so they are not roles.
- `Investment`: records an investor organization providing capital to another
  organization.
- `OwnershipRelationship`: records an organization owning another organization.
- `Opportunity`: an acquisition target being evaluated by a search fund.
- `Interaction`: an email, call, meeting or note logged against a person.

## Table map

Every table falls into one of five kinds. When adding a field, ask which kind it is; that
decides where it lives.

| Kind | Tables | Holds |
| --- | --- | --- |
| **Things** | `people`, `organizations`, `team_members` | One row per real-world thing. `team_members` is the workspace's own roster. |
| **Details of a thing** | `search_funds` | Extra columns only some organizations have (one row per search-fund organization). |
| **Child rows** (belong to one parent, deleted with it) | `person_education`, `person_employment`, `person_leads`, `interactions`, `person_lifecycle_periods`, `search_fund_target_industries`, `search_fund_target_geographies`, `search_fund_criteria` | Lists and history attached to a person or a search fund. |
| **Shared lists** (one row per distinct value, per workspace) | `schools`, `lead_sources`, `industries` | Names used by many records, stored once and spelled one way. Each workspace has its own. |
| **Links between records** | `organization_roles`, `investments`, `ownership_relationships`, `opportunities`, and `organizations.parent_organization_id` | Who or what relates to whom. |

**The rule of thumb:** one fact lives in exactly one place. A person's stage is never a
column on `people`. "Partnered" and "last contact" are calculated when read, never stored,
so they cannot go stale. Make something a child table when it is a list, repeats across
records, or has attributes of its own; leave one-per-person scalars (email, phone, country)
on the row.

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
created_by_acquisition boolean true only on the Operator period an acquisition itself created;
                             undoing or re-dating that acquisition touches only these rows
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
     │                                                      search_funds ──┬── N search_fund_target_industries ── industries
     │                                                                      ├── N search_fund_target_geographies
     │                                                                      └── 0..1 search_fund_criteria
     │
     ├── 1 ── N organization_roles N ── 1 organizations
     │           (investor, advisor, board member, broker, lender)
     ├── 1 ── N person_education N ── 0..1 schools
     ├── 1 ── N person_leads N ── 1 team_members
     ├── 1 ── N person_employment
     ├── 1 ── N interactions N ── 0..1 team_members (logged by)
     └── N ── 0..1 lead_sources

   organizations ── parent_organization_id ──> organizations
        (a search fund is the parent of its one operating company)
```

## Search funds and their operating company

A search fund is the **parent** and the operating company it acquires is the **child**.
The link lives on the child: the operating company's `organizations.parent_organization_id`
points at the search fund's organization.

For now this is strictly one fund to at most one company (the traditional single
acquisition, not a CCV or sponsor holding several companies). Postgres enforces it with a
partial unique index, `uq_organizations_one_operating_company_per_parent`, on
`parent_organization_id` for `OPERATING_COMPANY` rows, plus a check that an organization
cannot be its own parent. When multi-company structures are needed, drop that index.

The link is set in three ways, all with the same rules:

| How | Where |
| --- | --- |
| Attach or detach a company on a fund | `PATCH /api/search-funds/{id}` with `operating_company_id` |
| A searcher becomes an operator | the transition links the company to the fund of their current searcher period; undoing the transition unlinks it |
| An operator is created with a search fund | Add Person links the company to that fund |

Rules (in `app/services/organizations.py` and `app/services/lifecycle.py`): the target must
be an `operating_company`, a company can belong to only one parent, a parent can have only
one operating company, and there can be no loops. A conflict is refused with `409` (or
`422`) and nothing is overwritten.

## Child and lookup tables

These used to be columns on a wide table. The API still accepts and returns the same flat
fields; the service layer (`app/services/details.py`) writes them into these tables.

| Was | Now | Notes |
| --- | --- | --- |
| `people.mba_school`, `undergrad_school`, `graduation_year` | `person_education` + `schools` | One row per degree (`MBA`, `UNDERGRAD`, `OTHER`). `graduation_year` is the MBA year and sits on the MBA row, which may have no school if only the year is known. At most one MBA and one undergrad row per person. |
| `people.endurance_leads` (JSON names) | `person_leads` + `team_members` | Leads must be on the roster; an unknown name is refused with `422`. |
| `people.lead_source` (text) | `lead_sources`, via `people.lead_source_id` | Created on first use. |
| `organizations.industry` (text) | `industries`, via `organizations.industry_id` | The same list feeds a fund's target industries. |
| `search_funds.target_industries` (JSON) | `search_fund_target_industries` | Link to `industries`. |
| `search_funds.target_geographies` (JSON) | `search_fund_target_geographies` | One row per geography. |
| `search_funds.target_revenue_*`, `target_ebitda_*` | `search_fund_criteria` | One row per fund that has any range set. |
| `organizations.metadata_json` | removed | An unused catch-all. Add real columns instead. |

Shared lists (`schools`, `lead_sources`, `industries`, `team_members`) match names ignoring
case and extra spaces, so "Stanford GSB" and "stanford gsb " are one row. Deleting a person
deletes their child rows but never the shared list rows.

## Interactions and last contact

`interactions` holds one row per email, call, meeting or note: `person_id`, an optional
`organization_id` (the fund or company it was about), `interaction_type`, `occurred_at`,
`summary`, and `logged_by_id` (a team member). A person's **last contact** is the latest
`occurred_at`. It is calculated when the person is read (`last_contact_at`), never stored.

`person_employment` records jobs outside the lifecycle (consulting, banking, and so on):
`employer_name` is always set, and `organization_id` links to the CRM record when the
employer is also an organization.

## Deleting and re-parenting organizations

Both the Search Funds routes and the plain `/api/organizations` routes use the same rules:

- **Delete.** An organization that people's stage history, affiliations, investments,
  ownership stakes or deals still point at is refused with `409`, and nothing is deleted.
  Those records are history the CRM keeps. Deleting a fund removes its search-fund details
  and targets, and its operating company is kept but unlinked.
- **Re-parent.** Changing `parent_organization_id` or `organization_type` is checked
  against the single-company and no-loop rules above before anything is written.

## Still open

- `backed_by_home_firm` describes an investment, not a person. Derive it from `Investment`.
  Organizations and funds already do: "backed" means an investment from an organization
  with `is_home_firm`, the workspace's own firm. `people.backed_by_home_firm` (renamed from `endurance_backed` by `a7c3e91d5b20`) is still a
  stored column.
- Interactions record which team member logged them, but stage transitions do not record
  who made them, and there is no login yet, so nothing ties a team member to a signed-in
  user. Add `created_by` to `person_lifecycle_periods` once there are users.
- `Investment` is organization to organization only; the business model also allows a
  person as investor.
- `OwnershipRelationship` overlaps with `Investment` (which has an ownership percentage)
  and is empty. Decide whether to keep both.
- `SearchType` has only `traditional` and `self_funded`. The business model also lists
  CCV/sponsored, alternative and accelerator.
- What qualifies as a GAP search fund is Endurance's own definition; the database only
  stores the flag. Define it before relying on it.

## Modeling decisions

- Searchers and operators are lifecycle stages held by people, not separate entity types
  and not `organization_roles`. The API rejects them in `roles`, and the `roletype` enum no
  longer contains them, so the two can never disagree.
- A search fund is the parent of its operating company, through
  `Organization.parent_organization_id`. A dated `OwnershipRelationship` can additionally
  record ownership percentages and history when they matter.
- An opportunity is separate from ownership because a target is not owned until
  a transaction closes.
- ETA financial concepts such as purchase price, EBITDA, SDE, and purchase
  multiple live on an opportunity while it is being evaluated.
- AI automation and suggestions should consume CRM events later; they should not
  be mixed into the core organization and ownership tables.
- A person is in exactly one lifecycle stage at a time. The stage is derived from
  their current `person_lifecycle_periods` row, never stored on `people`.
- Stage changes are commands (`POST …/transitions`) that append history, not
  field updates, because time-in-stage and "what fund were they at" are
  reporting requirements a mutable column cannot answer.
- Values that repeat (schools, lead sources, industries) are shared rows, and lists
  (leads, targets, jobs) are child tables, so they can be searched and stay consistent.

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

### Later migrations

Applied in this order after the lifecycle migration. Each one copies existing data before
dropping the old columns, and each can be downgraded.

| Revision | Change |
| --- | --- |
| `13c26988d14d` | single operating company per parent (partial unique index) and no self-parent check |
| `edbc66411208` | a `search_funds` row for every search-fund organization; `search_type` becomes optional |
| `27d9c38a79d2` | `gap_search_fund` and `commitment_status` on `search_funds` |
| `9ae5794fc817` | `team_members` and `person_leads`; drops `people.endurance_leads` |
| `bdd43412053e` | `schools` and `person_education`; drops the three education columns |
| `9a005095cb93` | `lead_sources`; replaces `people.lead_source` with `lead_source_id` |
| `4b294354b4aa` | `industries` and the search fund target tables; drops `organizations.industry` and `metadata_json` |
| `2e78c3d25967` | `person_employment` |
| `2f965e44d1ec` | `roletype` loses searcher and operator, gains board member; refuses to run if such rows exist |
| `21c374303ba1` | `interactions` |

Run `alembic upgrade head` after pulling. Two of them refuse to run rather than lose data:
`4b294354b4aa` if any `organizations.metadata_json` still has content, and `2f965e44d1ec` if
any searcher or operator role rows remain.
