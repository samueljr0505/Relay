**SEARCH FUND BUSINESS
MODEL**

Business
Definitions, Roles, Lifecycle, Economics, Operating Structure, and CRM
Implications

*A business-side
reference for designing an ETA / search fund CRM*

Purpose: define the
real-world business objects and workflows the CRM must represent before
database fields, automations, or AI logic are finalized.



# 1. Executive Overview

A search fund is a form of entrepreneurship through
acquisition (ETA). Instead of founding a new company from scratch, one or two
entrepreneurs - commonly called searchers - raise capital and support from
investors, search for an existing privately held business, acquire control of
that business, and then step into an operating leadership role, often as CEO.
The objective is to own and operate the company for a meaningful period,
improve and grow it, and eventually create liquidity for the entrepreneur and investors.

The core funded-search model is economically unusual because
financing normally occurs in stages. First, investors fund the search itself:
salary, travel, diligence, sourcing tools, legal expenses, and other costs
required to find a company. If the searcher identifies an attractive
acquisition, a substantially larger acquisition financing is assembled.
Existing search investors may participate, and additional equity and debt
capital may also be used.

For CRM design, the most important implication is that the
ecosystem is not a static list of contacts and companies. It is a changing
network of people, search vehicles, investors, operating businesses, ownership
relationships, commitments, acquisitions, board relationships, interactions,
and lifecycle transitions.

# 2. Core Vocabulary and Definitions

|     |
| --- |

**Term**

|     |
| --- |

**Business
&#x20; definition**

|     |
| --- |

**CRM
&#x20; implication**

|     |
| --- |

ETA

|     |
| --- |

Entrepreneurship Through
&#x20; Acquisition: becoming an entrepreneur by acquiring and operating an existing
&#x20; business rather than starting one.

|     |
| --- |

Umbrella category for the ecosystem.

|     |
| --- |

Searcher

|     |
| --- |

The entrepreneur, or pair of
&#x20; entrepreneurs, actively seeking a company to acquire.

|     |
| --- |

A Person contact type during the
&#x20; search phase.

|     |
| --- |

Search Fund

|     |
| --- |

The investment/search vehicle
&#x20; organized to finance and support the search for an acquisition.

|     |
| --- |

A primary CRM entity with its own
&#x20; page and lifecycle.

|     |
| --- |

Search Capital

|     |
| --- |

Capital raised to pay the costs of
&#x20; finding and evaluating a company before an acquisition closes.

|     |
| --- |

Distinct from acquisition equity;
&#x20; should be modeled as an investment/commitment type.

|     |
| --- |

Acquisition Capital

|     |
| --- |

Equity and debt used to purchase the
&#x20; operating company after a target is selected.

|     |
| --- |

Transaction-level financing; not the
&#x20; same as search capital.

|     |
| --- |

Operating Company / OpCo

|     |
| --- |

The business acquired by the
&#x20; searcher and subsequently operated.

|     |
| --- |

A primary CRM entity with its own
&#x20; page.

|     |
| --- |

Operator

|     |
| --- |

A searcher who has completed an
&#x20; acquisition and is now operating the acquired company.

|     |
| --- |

A Person contact type after
&#x20; acquisition.

|     |
| --- |

Exited Operator

|     |
| --- |

An operator whose
&#x20; ownership/operating period has ended following a liquidity event or other
&#x20; departure.

|     |
| --- |

Historical lifecycle state; prior
&#x20; relationships must remain.

|     |
| --- |

Investor

|     |
| --- |

A person or organization providing
&#x20; search capital, acquisition equity, follow-on capital, advice, or some
&#x20; combination.

|     |
| --- |

Tracked as a contact/entity and
&#x20; through investment relationships.

|     |
| --- |

Prospect

|     |
| --- |

A person the firm is tracking before
&#x20; that person has formally launched or joined a search.

|     |
| --- |

Top of the recruiting/relationship
&#x20; lifecycle.

|     |
| --- |

Partnered Search

|     |
| --- |

A search led by two searchers rather
&#x20; than a solo searcher.

|     |
| --- |

Requires many-to-many
&#x20; Person-to-Search-Fund relationships.

|     |
| --- |

Board Member

|     |
| --- |

A director who participates in
&#x20; governance of the acquired company.

|     |
| --- |

Relationship to an Operating
&#x20; Company, not necessarily a lifecycle state.

|     |
| --- |

Seller / Owner

|     |
| --- |

The existing owner(s) of a target
&#x20; company from whom the business is acquired.

|     |
| --- |

May become a contact and transaction
&#x20; stakeholder.

|     |
| --- |

LOI

|     |
| --- |

Letter of Intent: a generally
&#x20; non-binding agreement outlining principal acquisition terms before full
&#x20; diligence and definitive documents.

|     |
| --- |

Important acquisition
&#x20; milestone/event.

|     |
| --- |

Due Diligence

|     |
| --- |

Detailed investigation of financial,
&#x20; legal, tax, commercial, operational, technology, insurance, HR, and other
&#x20; risks before closing.

|     |
| --- |

A deal-stage workflow and source of
&#x20; documents/tasks.

|     |
| --- |

Close

|     |
| --- |

Completion of the acquisition when
&#x20; ownership transfers and financing is funded.

|     |
| --- |

Triggers Searcher -> Operator and
&#x20; Search Fund -> Acquired transitions.

|     |
| --- |

Exit

|     |
| --- |

Liquidity event in which investors
&#x20; and/or the operator sell or otherwise realize their ownership.

|     |
| --- |

Triggers operator/fund/company
&#x20; lifecycle updates without deleting history.

# 3. The Search Fund Lifecycle

The traditional funded-search journey can be understood as a
sequence of connected business stages:

|     |
| --- |

**Stage**

|     |
| --- |

**What
&#x20; happens**

|     |
| --- |

**Primary
&#x20; records affected**

|     |
| --- |

0\. Prospect / Recruiting

|     |
| --- |

A potential future searcher is
&#x20; identified, recruited, cultivated, or tracked before launching a fund.

|     |
| --- |

Person

|     |
| --- |

1\. Raise Search Capital

|     |
| --- |

Searcher forms the vehicle, develops
&#x20; a thesis and investor materials, and raises enough capital to fund the search
&#x20; period.

|     |
| --- |

Person, Search Fund, Investors,
&#x20; Commitments

|     |
| --- |

2\. Search

|     |
| --- |

Searcher sources owners and
&#x20; companies, screens opportunities, builds a pipeline, and develops
&#x20; relationships with intermediaries and investors.

|     |
| --- |

Search Fund, Person, interactions,
&#x20; target pipeline

|     |
| --- |

3\. Acquisition Process

|     |
| --- |

A target advances from initial
&#x20; interest through valuation, LOI, diligence, financing, definitive
&#x20; documentation, and closing.

|     |
| --- |

Search Fund, target/Operating
&#x20; Company, Investors, financing

|     |
| --- |

4\. Operate

|     |
| --- |

Searcher becomes an operator, takes
&#x20; leadership of the acquired company, works with the board, and executes a
&#x20; value-creation plan.

|     |
| --- |

Person, Search Fund, Operating
&#x20; Company, Board, Investors

|     |
| --- |

5\. Exit / Liquidity

|     |
| --- |

Ownership is sold, recapitalized,
&#x20; transferred, or otherwise realized. The operator may leave or continue in
&#x20; some capacity.

|     |
| --- |

Person, Operating Company,
&#x20; Investors, lifecycle history

# 4. Stage 0 - Prospect and Recruiting

For an ETA investor such as Endurance, the relationship
often begins before a search fund exists. A prospective searcher may be an MBA
student, consultant, banker, operator, veteran, or other professional
considering ETA. The investor's goal is to identify strong prospective
entrepreneurs, build a relationship, understand their background and timing,
and potentially become an early backer when they launch.

·      
Prospect Score: an internal assessment used to
prioritize recruiting or relationship effort. It is not an industry-standard
search fund metric.

·      
Lead Source: how the person entered the firm's
network - referral, MBA program, conference, inbound, existing portfolio
relationship, etc.

·      
MBA / undergraduate education: useful because
business schools are major nodes in the search-fund ecosystem.

·      
Last Contact: important relationship-management
information; ideally derived from interactions rather than manually maintained
forever.

·      
Endurance Lead(s): internal employees
responsible for the relationship. Multiple owners may exist.

A Prospect becomes a Searcher when the individual actually
launches or joins a search vehicle. That transition should preserve the
prospect record, score, sourcing history, and prior interactions.

# 5. Stage 1 - Forming and Funding the Search

In a traditional funded search, the searcher raises a
relatively small pool of search capital from a group of investors. This capital
is intended to finance the search process, not to buy the company itself.
Investors are underwriting the entrepreneur before the acquisition target is
known.

## What search capital pays for

·      
Searcher salary or draw during the search.

·      
Travel and owner meetings.

·      
CRM, databases, data providers, mailing, and
sourcing tools.

·      
Accounting, legal, and organizational costs.

·      
Initial diligence and transaction expenses.

·      
Other overhead required to conduct a dedicated
full-time search.

## What investors receive

Exact terms vary by fund and jurisdiction, but search
investors generally receive contractual/economic rights tied to their initial
search investment and an opportunity to participate in the later acquisition
financing. The CRM should therefore distinguish a person's or organization's
status as a relationship from the specific capital commitments and investments
that person or organization has made.

# 6. Stage 2 - How the Search Actually Runs

The search phase is effectively a highly focused acquisition
sourcing organization. The searcher develops acquisition criteria, identifies
industries, builds lists of companies, contacts business owners, develops
referral sources, evaluates inbound opportunities, and repeatedly filters a
large universe down to a small number of actionable targets.

## Typical search workflow

1.         
Define acquisition criteria: geography, industry
characteristics, size, recurring revenue, customer concentration, margins,
growth, owner motivation, and other attributes.

2.         
Develop industry theses and priority sectors.

3.         
Source targets through proprietary outreach,
brokers, bankers, accountants, lawyers, investors, CEOs, and other referral
channels.

4.         
Conduct initial owner conversations and
determine willingness to sell.

5.         
Review preliminary financial and business
information.

6.         
Evaluate valuation, financing feasibility,
quality of earnings, market attractiveness, and operational fit.

7.         
Advance the strongest opportunity into an
indication of interest or LOI.

8.         
Conduct confirmatory diligence and arrange
financing.

9.         
Negotiate definitive agreements and close the
acquisition.

## Why many searches do not immediately become acquisitions

A searcher can review hundreds of companies because most
opportunities fail one or more tests: the owner is not ready to sell, valuation
expectations are too high, the company is too small or too risky, customer
concentration is excessive, diligence uncovers problems, financing is
unavailable, or another buyer wins. The CRM therefore needs to preserve
relationships even when no transaction occurs.

# 7. What Makes a Typical Search-Fund Target

There is no universal target template, but the model
generally favors established, profitable businesses rather than venture-stage
startups. Searchers often seek companies that are understandable, durable,
cash-generative, and capable of supporting a first-time CEO.

|     |
| --- |

**Attribute**

|     |
| --- |

**Why
&#x20; it matters**

|     |
| --- |

Recurring / repeat revenue

|     |
| --- |

Improves revenue visibility and
&#x20; reduces dependence on constant new customer acquisition.

|     |
| --- |

Healthy margins and cash flow

|     |
| --- |

Supports debt service, reinvestment,
&#x20; and resilience.

|     |
| --- |

Fragmented or growing market

|     |
| --- |

Can provide room for organic growth,
&#x20; share gains, or add-on acquisitions.

|     |
| --- |

Low customer concentration

|     |
| --- |

Reduces risk that one customer can
&#x20; materially impair the company.

|     |
| --- |

Low capital intensity

|     |
| --- |

More cash can be used for debt
&#x20; paydown and growth rather than constant replacement capex.

|     |
| --- |

Stable industry

|     |
| --- |

First-time CEOs generally benefit
&#x20; from businesses without binary technology or regulatory risk.

|     |
| --- |

Owner succession need

|     |
| --- |

Many opportunities arise because a
&#x20; founder wants liquidity or retirement but cares about continuity.

|     |
| --- |

Manageable size

|     |
| --- |

The purchase price must be
&#x20; financeable by the investor group and lenders.

|     |
| --- |

Strong middle management / employees

|     |
| --- |

The searcher is usually buying an
&#x20; existing organization, not rebuilding every function on day one.

# 8. Stage 3 - Acquisition Process and Deal Structure

Once a searcher identifies a compelling company, the search
changes from broad sourcing to transaction execution. The searcher must
simultaneously evaluate the business, negotiate with the seller, coordinate
advisers, raise acquisition financing, and prepare to become CEO.

## Simplified acquisition funnel

Target identified -> owner dialogue -> preliminary
evaluation -> valuation / indication -> LOI -> exclusivity ->
diligence -> financing -> definitive documents -> closing.

## Sources of acquisition financing

|     |
| --- |

**Source**

|     |
| --- |

**Meaning**

|     |
| --- |

Investor equity

|     |
| --- |

Cash contributed by search-fund
&#x20; investors and potentially new investors in exchange for ownership.

|     |
| --- |

Senior debt

|     |
| --- |

Bank or private lender financing
&#x20; with priority repayment and contractual interest/amortization.

|     |
| --- |

Seller financing / seller note

|     |
| --- |

A portion of the purchase price
&#x20; remains payable to the seller over time.

|     |
| --- |

Rollover equity

|     |
| --- |

Seller retains a portion of
&#x20; ownership in the post-close company rather than receiving 100% cash.

|     |
| --- |

Earnout / contingent consideration

|     |
| --- |

Part of purchase price depends on
&#x20; future performance or specified conditions.

|     |
| --- |

Other structured capital

|     |
| --- |

Depending on the deal, subordinated
&#x20; debt, preferred equity, or other structures may be used.

The exact capital structure is deal-specific. The CRM should
not assume every acquisition has the same financing mix. Investments,
commitments, debt, and seller rollover are transaction relationships rather
than fixed fields on a Person.

# 9. Stage 4 - The Searcher Becomes the Operator

Closing fundamentally changes the entrepreneur's role.
During the search, the entrepreneur is primarily a deal sourcer, evaluator,
fundraiser, and relationship manager. After closing, the entrepreneur becomes
responsible for the day-to-day performance of an operating business.

|     |
| --- |

**Searcher
&#x20; role before close**

|     |
| --- |

**Operator
&#x20; role after close**

|     |
| --- |

Build target pipeline

|     |
| --- |

Lead employees and management team

|     |
| --- |

Contact owners

|     |
| --- |

Set priorities and operating cadence

|     |
| --- |

Evaluate industries

|     |
| --- |

Serve customers and protect revenue

|     |
| --- |

Build financial models

|     |
| --- |

Manage cash, budgets, hiring, and
&#x20; capital allocation

|     |
| --- |

Negotiate transaction

|     |
| --- |

Execute strategic initiatives

|     |
| --- |

Raise acquisition capital

|     |
| --- |

Report to and work with the board

|     |
| --- |

Coordinate diligence

|     |
| --- |

Develop leaders and organizational
&#x20; culture

|     |
| --- |

Prepare transition plan

|     |
| --- |

Grow enterprise value over the
&#x20; holding period

# 10. Governance After the Acquisition

The operator is an equity-owning CEO but is not simply an
unrestricted owner. Search-fund acquisitions commonly have a board of directors
that includes investor representatives and sometimes independent directors. The
board provides governance, mentorship, accountability, and approval for major
decisions.

·      
CEO / Operator: runs the company day to day.

·      
Board: oversees the CEO, approves major
strategic/capital decisions, and supports the operator.

·      
Investors / shareholders: own equity and
exercise rights defined in the governing documents.

·      
Management team: functional leaders responsible
for executing the operating plan.

·      
Lenders: do not own common equity but impose
financial covenants and repayment obligations.

CRM implication: Board membership should be a
Person-to-Operating-Company relationship with start/end dates. It should not be
treated as the person's ETA lifecycle stage.

# 11. Ownership and Searcher Economics

A central feature of the model is alignment between the
entrepreneur and investors. The searcher typically earns or receives meaningful
equity in the acquired business, often subject to vesting, performance, time,
transaction terms, or other conditions. Exact economics vary materially across
deals and should not be hard-coded as universal rules.

For CRM purposes, separate four ideas: (1) who the investor
is, (2) what they committed, (3) what they actually invested, and (4) what
ownership/security they received. Those are different business facts and may
change at different times.

# 12. Stage 5 - Exit and Liquidity

The operating period is normally the longest phase.
Eventually, liquidity may occur through a strategic sale, sale to another
financial sponsor, recapitalization, management/owner transaction, or another
structure. An exit does not mean the historical CRM record should disappear.

·      
Person lifecycle: Operator -> Exited.

·      
Operating Company relationship: retain the
historical operator/board relationship and end date.

·      
Search Fund: retain its history and acquisition
link.

·      
Investor records: retain invested amounts,
ownership history, and realized outcome data if tracked.

·      
Company: may remain in the CRM as an exited
former portfolio company.

The CRM's value compounds over time only if it preserves
this history. Deleting or overwriting old relationships would destroy
information about sourcing, conversion, investor participation, operator
development, and outcomes.

# 13. The Major People Roles in the Ecosystem

|     |
| --- |

**Role**

|     |
| --- |

**What
&#x20; the role actually means**

|     |
| --- |

**Key
&#x20; relationships**

|     |
| --- |

Prospect

|     |
| --- |

Potential future searcher being
&#x20; cultivated before launch.

|     |
| --- |

Endurance leads, education, prior
&#x20; employment, interactions

|     |
| --- |

Searcher

|     |
| --- |

Entrepreneur actively trying to
&#x20; acquire a company.

|     |
| --- |

Search Fund, co-searcher, investors,
&#x20; targets

|     |
| --- |

Operator

|     |
| --- |

Searcher who completed an
&#x20; acquisition and now leads the acquired company.

|     |
| --- |

Operating Company, Search Fund,
&#x20; board, investors

|     |
| --- |

Exited Operator

|     |
| --- |

Former operator after
&#x20; liquidity/departure.

|     |
| --- |

Historical OpCo and Search Fund
&#x20; relationships

|     |
| --- |

Investor

|     |
| --- |

Capital provider and often
&#x20; mentor/adviser in the ecosystem.

|     |
| --- |

Search Funds, acquisition
&#x20; investments, boards

|     |
| --- |

Co-searcher / Partner

|     |
| --- |

Second entrepreneur jointly leading
&#x20; the same search.

|     |
| --- |

Same Search Fund; later potentially
&#x20; same OpCo

|     |
| --- |

Board Member

|     |
| --- |

Director governing the acquired
&#x20; company.

|     |
| --- |

Operating Company and shareholders

|     |
| --- |

Seller

|     |
| --- |

Owner transferring some or all
&#x20; ownership of the target.

|     |
| --- |

Operating Company / acquisition
&#x20; transaction

|     |
| --- |

Lender

|     |
| --- |

Provider of debt capital.

|     |
| --- |

Acquisition / Operating Company

|     |
| --- |

Broker / Intermediary

|     |
| --- |

Adviser marketing a company or
&#x20; facilitating introductions.

|     |
| --- |

Targets, sellers, searchers

|     |
| --- |

Lawyer / Accountant / Diligence
&#x20; adviser

|     |
| --- |

Professional adviser supporting
&#x20; transaction execution.

|     |
| --- |

Acquisition process

|     |
| --- |

Internal Endurance Lead

|     |
| --- |

CRM user responsible for the firm's
&#x20; relationship with a person/fund/company.

|     |
| --- |

People, Search Funds, Operating
&#x20; Companies

# 14. Search Fund vs. Operating Company

|     |
| --- |

**Search
&#x20; Fund**

|     |
| --- |

**Operating
&#x20; Company**

|     |
| --- |

Vehicle/entity associated with the
&#x20; search.

|     |
| --- |

Actual business that sells
&#x20; products/services and employs people.

|     |
| --- |

Exists before an acquisition.

|     |
| --- |

Exists independently before the
&#x20; searcher buys it.

|     |
| --- |

Has searchers, investors,
&#x20; commitments, search dates, and search status.

|     |
| --- |

Has operators, employees, customers,
&#x20; revenue, sector, board, and ownership.

|     |
| --- |

Lifecycle may be Searching ->
&#x20; Acquired -> Concluded.

|     |
| --- |

Lifecycle may be active portfolio
&#x20; -> exited/former portfolio, depending on CRM convention.

|     |
| --- |

Can exist without an Operating
&#x20; Company while searching.

|     |
| --- |

Can exist before being linked to a
&#x20; Search Fund.

|     |
| --- |

After acquisition, links to the
&#x20; acquired Operating Company.

|     |
| --- |

After acquisition, links back to the
&#x20; Search Fund and operator(s).

# 15. Traditional, Self-Funded, Accelerator, and Other Search Types

The ETA ecosystem contains multiple acquisition paths. The
CRM should record the search type because financing, investor participation,
economics, and workflow can differ.

|     |
| --- |

**Type**

|     |
| --- |

**General
&#x20; meaning**

|     |
| --- |

Traditional / Funded Search

|     |
| --- |

Searcher raises dedicated search
&#x20; capital from a group of investors before knowing the acquisition target;
&#x20; later raises acquisition capital.

|     |
| --- |

Self-Funded Search

|     |
| --- |

Searcher finances the search
&#x20; personally or with limited outside search capital, often raising equity only
&#x20; when a deal is identified.

|     |
| --- |

Accelerator Search

|     |
| --- |

Searcher participates in an
&#x20; organization/program that provides capital, infrastructure, mentorship, or
&#x20; standardized support for the search.

|     |
| --- |

CCV / Sponsored / Other structured
&#x20; model

|     |
| --- |

A sponsor or investment platform
&#x20; provides a more institutionalized source of capital/support. Exact economics
&#x20; and governance depend on the specific model.

|     |
| --- |

Partnered Search

|     |
| --- |

Two searchers jointly lead the same
&#x20; search; this is a team structure and can coexist with another search-fund
&#x20; type.

Because labels vary across the ecosystem, Search Fund Type
should be controlled but extensible. The application should avoid assuming that
every 'traditional,' 'accelerator,' or sponsored search has identical
legal/economic terms.

# 16. Commitment Status - Business Meaning

A commitment status in your CRM should describe Endurance's
relationship/decision regarding a specific Search Fund or investment
opportunity. It is not an intrinsic characteristic of the Search Fund itself in
the abstract. For a single-firm internal CRM it can be displayed on the Search
Fund record, but conceptually it belongs to the firm's relationship with that
fund.

|     |
| --- |

**Status**

|     |
| --- |

**Recommended
&#x20; business interpretation**

|     |
| --- |

Qualified

|     |
| --- |

Opportunity/searcher has passed
&#x20; initial screening and is worth active evaluation.

|     |
| --- |

Accepted

|     |
| --- |

The opportunity has been accepted
&#x20; into the firm's active process or has met an internal threshold; exact
&#x20; internal definition should be standardized.

|     |
| --- |

Committed

|     |
| --- |

Endurance has agreed to
&#x20; invest/commit capital, subject to the firm's actual legal process.

|     |
| --- |

Invested

|     |
| --- |

Capital has actually been funded or
&#x20; the investment has closed.

|     |
| --- |

Passed

|     |
| --- |

Endurance evaluated the opportunity
&#x20; and chose not to proceed.

|     |
| --- |

Rejected

|     |
| --- |

Opportunity was screened out or
&#x20; declined; distinguish from Passed only if the firm has a real operational
&#x20; reason to do so.

Important: 'Accepted' versus 'Qualified' and 'Passed' versus
'Rejected' should be defined internally before implementation. If employees
cannot consistently explain the difference, the system should not encode both
as separate states.

# 17. GAP Search Fund, Endurance Backed, and Other Firm-Specific Fields

Some fields are specific to Endurance's workflow rather than
universal search-fund terminology. Those should be documented explicitly so
future users and developers do not assume an industry-standard meaning.

|     |
| --- |

**Field**

|     |
| --- |

**Recommended
&#x20; definition**

|     |
| --- |

GAP Search Fund

|     |
| --- |

Boolean internal classification. The
&#x20; precise business rule for what qualifies as a GAP fund should be written by
&#x20; Endurance and stored in product documentation.

|     |
| --- |

Endurance Backed Operator

|     |
| --- |

Whether Endurance backed the
&#x20; individual/company in the relevant search/acquisition context. This should
&#x20; have a clear event/relationship basis rather than being inferred from the
&#x20; person's current type.

|     |
| --- |

Endurance Lead(s)

|     |
| --- |

Internal CRM users responsible for
&#x20; the relationship. Multiple leads may be assigned.

|     |
| --- |

Prospect Score

|     |
| --- |

Internal 1-5 relationship/recruiting
&#x20; score for prospective searchers.

|     |
| --- |

Lead Source

|     |
| --- |

Origin of the relationship or
&#x20; prospect.

# 18. Investor Commitments vs. Investments

These terms should be separated because they represent
different moments in the capital process.

|     |
| --- |

**Concept**

|     |
| --- |

**Meaning**

|     |
| --- |

**Example**

|     |
| --- |

Commitment

|     |
| --- |

An agreement or intended amount to
&#x20; provide capital, subject to applicable documents/conditions.

|     |
| --- |

Investor commits $X to the search or
&#x20; acquisition.

|     |
| --- |

Investment / Funded Amount

|     |
| --- |

Capital actually contributed.

|     |
| --- |

Investor wires $X at close.

|     |
| --- |

Ownership

|     |
| --- |

Security/economic interest received
&#x20; in exchange for capital.

|     |
| --- |

Common equity, preferred equity, or
&#x20; another security.

|     |
| --- |

Investment Type

|     |
| --- |

Why/where the capital was invested.

|     |
| --- |

Search capital, acquisition equity,
&#x20; follow-on equity.

|     |
| --- |

Realization

|     |
| --- |

Cash or value returned to the
&#x20; investor.

|     |
| --- |

Distribution, recapitalization, sale
&#x20; proceeds.

# 19. Relationship Map for the CRM

The following is the business graph the database is trying
to represent. This is why the CRM should be relational rather than one giant
Company or Contact table.

PERSON (Prospect -> Searcher -> Operator -> Exited)

      | searches through

SEARCH FUND

      | backed by

INVESTORS / INVESTMENTS

      | acquires

OPERATING COMPANY

      | led by

OPERATOR(S)

      | governed by

BOARD

      | eventually may reach

EXIT / LIQUIDITY

# 20. Business Events That Should Drive CRM Changes

|     |
| --- |

**Real-world
&#x20; event**

|     |
| --- |

**CRM
&#x20; changes**

|     |
| --- |

Prospect decides to launch a search

|     |
| --- |

Person Prospect -> Searcher;
&#x20; create/link Search Fund; preserve prospect history.

|     |
| --- |

Two people partner

|     |
| --- |

Link both People to the same Search
&#x20; Fund; Partnered = Yes.

|     |
| --- |

Investor commits to search

|     |
| --- |

Create investor commitment
&#x20; relationship to Search Fund.

|     |
| --- |

Search Fund launches

|     |
| --- |

Set launch date and Searching
&#x20; lifecycle.

|     |
| --- |

LOI signed

|     |
| --- |

Record acquisition milestone; link
&#x20; candidate target if target tracking exists.

|     |
| --- |

Acquisition closes

|     |
| --- |

Searcher -> Operator; Search Fund
&#x20; -> Acquired; create/link Operating Company; create acquisition
&#x20; investments; establish board/ownership relationships.

|     |
| --- |

New investor joins at acquisition

|     |
| --- |

Create acquisition investment even
&#x20; if investor did not fund the search.

|     |
| --- |

Board member added

|     |
| --- |

Create Person-to-Operating-Company
&#x20; board relationship with effective date.

|     |
| --- |

Operator exits company

|     |
| --- |

End active operator relationship;
&#x20; Operator -> Exited when appropriate; preserve history.

|     |
| --- |

Company sold

|     |
| --- |

Record exit event and realization
&#x20; data; preserve company, investors, board, and historical operator links.

# 21. Business Rules the Product Should Enforce

·      
A Person has one current Contact Type at a time.

·      
Lifecycle history is never erased when Contact
Type changes.

·      
A Search Fund can have one or multiple
searchers.

·      
A Person can retain historical relationships to
prior Search Funds and Operating Companies.

·      
An Operating Company can have multiple people
relationships, including operators and board members.

·      
A Search Fund can exist without an Operating
Company while it is searching.

·      
An Operating Company should not be stored as a
text field on a Person; it is a linked entity.

·      
Investor commitments and investments are
relationships/transactions, not descriptive text on the searcher.

·      
Multiple internal Endurance users can own a
relationship.

·      
Closing an acquisition is a multi-entity event
and should update all affected records atomically.

·      
Exit ends or changes relationships but does not
delete historical records.

·      
Firm-specific classifications must have written
definitions so different users apply them consistently.

# 22. Recommended Business Taxonomy for the Product

|     |
| --- |

**Object**

|     |
| --- |

**Recommended
&#x20; lifecycle / categories**

|     |
| --- |

Person Contact Type

|     |
| --- |

Prospect | Searcher | Operator |
&#x20; Exited | Investor

|     |
| --- |

Search Fund Lifecycle

|     |
| --- |

Searching | Acquired | Concluded

|     |
| --- |

Search Fund Type

|     |
| --- |

Traditional | CCV/Sponsored | Self
&#x20; Funded | Alternative | Accelerator

|     |
| --- |

Partnered

|     |
| --- |

Yes | No

|     |
| --- |

GAP Search Fund

|     |
| --- |

Yes | No - internal definition
&#x20; required

|     |
| --- |

Commitment Status

|     |
| --- |

Qualified | Accepted | Committed |
&#x20; Invested | Passed | Rejected

|     |
| --- |

Prospect Score

|     |
| --- |

1 | 2 | 3 | 4 | 5

|     |
| --- |

Operating Company relationship

|     |
| --- |

Operator | Board Member | Executive
&#x20; \| Other, as needed

|     |
| --- |

Interaction Type

|     |
| --- |

Email | Call | Meeting | Note |
&#x20; Other

|     |
| --- |

Investment Type

|     |
| --- |

Search Capital | Acquisition Equity
&#x20; \| Follow-on | Other

# 23. Example End-to-End Case

This example shows how the business model translates into
the CRM without duplicating data.

|     |
| --- |

**Step**

|     |
| --- |

**What
&#x20; happens**

|     |
| --- |

Prospect

|     |
| --- |

Sarah Chen is identified while at
&#x20; business school. Endurance records her education, Prospect Score, Lead
&#x20; Source, Endurance leads, and interactions.

|     |
| --- |

Launch

|     |
| --- |

Sarah decides to pursue ETA and
&#x20; launches Summit Search Partners. Sarah becomes a Searcher; Summit becomes a
&#x20; Search Fund in Searching status.

|     |
| --- |

Fundraise

|     |
| --- |

Multiple investors commit search
&#x20; capital to Summit. Those commitments are recorded as investor-to-Search-Fund
&#x20; relationships.

|     |
| --- |

Search

|     |
| --- |

Sarah spends the search period
&#x20; sourcing and evaluating companies. The CRM continues tracking interactions
&#x20; and relationship activity.

|     |
| --- |

Acquisition

|     |
| --- |

Summit agrees to acquire ABC Fire
&#x20; & Safety. Acquisition equity and debt are arranged; the transaction
&#x20; closes.

|     |
| --- |

Transition

|     |
| --- |

Sarah's current Contact Type changes
&#x20; Searcher -> Operator. Summit changes Searching -> Acquired. ABC Fire
&#x20; becomes linked as the Operating Company.

|     |
| --- |

Operate

|     |
| --- |

Sarah serves as CEO. Investor
&#x20; representatives join the board. Board relationships, ownership/investment
&#x20; records, and ongoing interactions are preserved.

|     |
| --- |

Exit

|     |
| --- |

Years later ABC Fire is sold. Sarah
&#x20; becomes Exited if she leaves the operating role. The company, Summit,
&#x20; investments, board relationships, and lifecycle history remain available for
&#x20; reporting.

# 24. Product Design Principle

The CRM should model the business as it actually exists:
people change states, funds search, investors commit capital, funds acquire
companies, searchers become operators, boards govern companies, and exits end
active ownership without erasing history. The product's competitive advantage
comes from encoding these ETA relationships natively rather than forcing them
into generic Contact / Company / Deal fields.

# 25. Reference Notes

This document uses the traditional/core search-fund model as
the baseline while recognizing that self-funded, accelerator, sponsored,
partnered, and other ETA structures can differ materially. Legal documents, tax
treatment, governance rights, searcher equity, investor step-up economics,
financing structures, and exit mechanics vary by transaction and jurisdiction;
those details should be represented as configurable business data rather than
hard-coded universal assumptions.

Primary background references used in preparing this
business overview: Stanford Graduate School of Business, Search Fund Primer and
2024 Search Fund Study; IESE Business School, International Search Funds - 2024
and International Search Fund Center materials. These sources describe the core
model as an entrepreneur raising search capital, finding and acquiring a
privately held business, operating it for the medium to long term, and
ultimately reaching liquidity.
