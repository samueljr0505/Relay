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
- `Person`: a human being who can hold multiple roles across organizations.
- `SearchFund`: search-specific details for a search-fund organization.
- `OrganizationRole`: connects a person to an organization as a searcher,
  operator, investor, broker, or another role.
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
  -> OrganizationRole: operator of Apple
```

## The People domain

### The problem with the current shape

`people` is a single wide table carrying four unrelated kinds of information:
identity, education, Endurance's funnel position, and career role. The column
`lifecycle_stage` conflates two independent axes:

```text
prospect          a PIPELINE state   - Endurance may invest in them
searcher          a CAREER role      - a fact about their working life
operator          a CAREER role
investor          a CAREER role
exited_operator   a CAREER state
```

A searcher Endurance has not contacted yet is both `prospect` and `searcher`, and
one column cannot say that. The ETA pattern that matters most is worse: an exited
operator who now angel-invests in search funds is `exited_operator` *and*
`investor` at the same time. One column forces a choice and silently loses the
other fact.

### The two axes

| Axis | Question | Where it lives |
| --- | --- | --- |
| Career | What do they do, and where? | `organization_roles` |
| Pipeline | Where are they in Endurance's funnel? | `person_pipeline` |

A person can hold several career roles at once and over time. A person has at
most one open pipeline entry. Keeping them apart is what lets both be true.

### Tables

`people` - identity only.

```text
id, first_name, last_name, email (unique), phone, linkedin_url,
country_code, created_at, updated_at
```

`users` - Endurance team members. Distinct from `people`, who are CRM contacts.
Needed so ownership, assignment, and audit trails can be real foreign keys
instead of name strings.

```text
id, email (unique), display_name, is_active, created_at, updated_at
```

`schools` + `person_education` - replaces `mba_school`, `undergrad_school`, and
`graduation_year`. A person may hold several degrees, and "MBA: Top 10" has to be
a query rather than string matching against free text.

```text
schools:           id, name, country_code, tier
person_education:  id, person_id, school_id, degree, graduation_year
                   unique (person_id, school_id, degree)
```

`organization_roles` - unchanged in shape, and already correct. This is the
career axis. `starts_at` / `ends_at` make it the career history table too, so no
separate history table is needed.

```text
id, person_id, organization_id, role_type, title, starts_at, ends_at
```

`pipeline_stages` - lookup, so stages can be reordered or renamed without a
schema change.

```text
id, key, label, sort_order, is_terminal
seed: researching, contacted, qualified, diligence, committed, invested, passed
```

`person_pipeline` - the "prospect" concept. One row per person Endurance is
evaluating. Absence of a row means they are simply a contact, not a prospect.

```text
id, person_id (unique), stage_id, owner_id -> users, source_id -> lead_sources,
score (0-5), next_action_at, entered_stage_at, created_at, updated_at
```

`pipeline_events` - append-only stage history. Answers "how long did they sit in
diligence" and "who moved them", which a mutable column cannot.

```text
id, person_pipeline_id, from_stage_id, to_stage_id, changed_by -> users,
changed_at, note
```

`lead_sources` - lookup, replacing the free-text `lead_source`.

```text
id, key, label
```

`person_assignments` - replaces the `endurance_leads` JSONB array.

```text
id, person_id, user_id, assignment_role ('lead' | 'secondary')
unique (person_id, user_id)
```

### Relationships

```text
                          schools
                             | 1
                             | N
   people 1 ------- N person_education

   people 1 ------- N organization_roles N ------- 1 organizations
                                                        | 1
                                                        | 0..1
                                                    search_funds

   people 1 ------- 0..1 person_pipeline 1 ------- N pipeline_events
                              | N                        | N
                              | 1                        | 1
                    pipeline_stages / lead_sources     users

   people 1 ------- N person_assignments N ------- 1 users
```

### Where the current columns go

| Column on `people` today | Destination |
| --- | --- |
| `mba_school`, `undergrad_school`, `graduation_year` | `person_education` + `schools` |
| `lifecycle_stage` | split: `organization_roles` (career) and `person_pipeline.stage_id` (funnel) |
| `prospect_score`, `lead_source` | `person_pipeline` |
| `endurance_leads` | `person_assignments` + `users` |
| `endurance_backed` | derived from `Investment`; it describes a fund or company, not a person |

`people` goes from 15 columns to 8.

### The People page tabs become queries

| Tab | Definition |
| --- | --- |
| Prospects | has a `person_pipeline` row in a non-terminal stage |
| Searchers | open `searcher` role (`ends_at IS NULL`) |
| Operators | open `operator` role |
| Exited Operators | `operator` role with `ends_at IS NOT NULL` |
| Investors | open `investor` role |

These overlap on purpose. One person legitimately appears under several tabs,
which is the behaviour the single column made impossible.

### Deliberate non-normalizations

Normalizing has a cost and these are not worth paying:

- `country_code` stays a column on `people`. A countries table buys nothing.
- No subtype tables for people. There are no person subtypes once career role
  moves to `organization_roles`; the fields that looked type-specific were
  pipeline fields. Contrast `search_funds`, which is a genuine subtype of
  `organizations` and should stay.
- No denormalized `lifecycle_stage` cache. The tab counts are joins over
  indexed foreign keys and stay fast well past the scale of this dataset. Add a
  materialized view only if measurement says so.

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
  be mixed into the core organization and ownership tables.- A person's career role and their position in Endurance's funnel are separate
  axes and must not share a column. See "The People domain" above.
- Pipeline stage transitions are recorded as events, not just as a mutable
  column, because time-in-stage and attribution are reporting requirements.
- Lookup tables (`pipeline_stages`, `lead_sources`, `schools`) exist so business
  vocabulary can change without a migration.
- `users` is separate from `people`. Team members and CRM contacts have
  different lifecycles, and conflating them makes permissions impossible later.

## Migration path

This is ordered so nothing is destructive until the backfill is verified.

1. Adopt Alembic. `Base.metadata.create_all` creates missing tables but never
   missing columns, so every model change since the last fresh database is
   already invisible to existing environments. Nothing below is safe without it.
2. Create the lookup tables and seed them: `users`, `schools`, `lead_sources`,
   `pipeline_stages`.
3. Create `person_education`, `person_pipeline`, `pipeline_events`,
   `person_assignments`.
4. Backfill. `mba_school` / `undergrad_school` become `person_education` rows;
   people with `lifecycle_stage = 'prospect'` get a `person_pipeline` row
   carrying `prospect_score` and `lead_source`; other lifecycle values become
   `organization_roles` where an organization is known, and are otherwise
   reported for manual triage.
5. Add `ondelete="CASCADE"` to `organization_roles.person_id`, and a unique
   constraint on `people.email`.
6. Update the API and UI to read the new shape.
7. Drop the migrated columns from `people` only after step 6 ships.
