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
  be mixed into the core organization and ownership tables.