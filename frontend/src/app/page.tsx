"use client";

import { FormEvent, useState } from "react";

type IconName =
  | "activity"
  | "bell"
  | "building"
  | "chevronDown"
  | "chevronRight"
  | "clock"
  | "filter"
  | "grid"
  | "help"
  | "layout"
  | "menu"
  | "plus"
  | "search"
  | "settings"
  | "spark"
  | "users";

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    activity: <><path d="M3 12h4l2-7 4 14 2-7h6" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    building: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h2M14 7h2M8 11h2M14 11h2M8 15h2M14 15h2M11 21v-3h2v3" /></>,
    chevronDown: <path d="m6 9 6 6 6-6" />,
    chevronRight: <path d="m9 18 6-6-6-6" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    filter: <path d="M4 5h16M7 12h10m-7 7h4" />,
    grid: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.3 2.3 0 1 1 3.6 1.9c-.9.6-1.4 1-1.4 2.1M12 16h.01" /></>,
    layout: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M9 10h12" /></>,
    menu: <><path d="M5 6h14M5 12h14M5 18h14" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4 4" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.7 1.7-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.2h-2.4v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1L8 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H6.7v-2.4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L8 8.6l1.7-1.7.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5v-.2h2.4v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.7 1.7-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.2V14h-.2a1.7 1.7 0 0 0-1.5 1Z" /></>,
    spark: <><path d="m12 3 1.1 5.9L19 10l-5.9 1.1L12 17l-1.1-5.9L5 10l5.9-1.1L12 3Z" /><path d="m19 16 .5 2.5L22 19l-2.5.5L19 22l-.5-2.5L16 19l2.5-.5L19 16Z" /></>,
    users: <><path d="M16 20v-1.5a4.5 4.5 0 0 0-4.5-4.5h-3A4.5 4.5 0 0 0 4 18.5V20" /><circle cx="10" cy="7" r="3" /><path d="M16 4.5a3 3 0 0 1 0 5.8M20 20v-1.5a4.5 4.5 0 0 0-2.5-4" /></>,
  };

  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

const companies = [
  ["Northstar Health", "Marina Coast", "Healthcare", "12 min ago", "Active", "#e6a35c"],
  ["Arcwell Systems", "Theo Martin", "Technology", "34 min ago", "Active", "#5ea7a1"],
  ["Juniper & Co.", "Amelia Chen", "Professional services", "1 hr ago", "New", "#dd7b62"],
  ["Brightline Market", "Samir Patel", "Retail", "3 hrs ago", "At risk", "#8d8bb0"],
  ["Pioneer Works", "Olivia Grant", "Manufacturing", "Yesterday", "Active", "#7ca8cb"],
  ["Lumen House", "Marcus Bell", "Real estate", "Yesterday", "New", "#d28c68"],
  ["Evergreen Studio", "Noah Williams", "Design", "Aug 21, 2026", "Active", "#83b993"],
  ["Cedar & Stone", "Iris Jackson", "Consumer goods", "Aug 20, 2026", "Inactive", "#b4a28d"],
];

type Company = (typeof companies)[number];

type Organization = {
  id: string;
  name: string;
  organization_type: string;
  industry: string | null;
  created_at: string;
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

function NavItem({ name, label, active = false }: { name: IconName; label: string; active?: boolean }) {
  return <button className={`nav-item ${active ? "active" : ""}`} aria-label={label} title={label}><Icon name={name} size={19} /></button>;
}

export default function Home() {
  const [companyRows, setCompanyRows] = useState<Company[]>(companies);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    name: "",
    industry: "",
    website: "",
  });

  async function openCreateCompany() {
    setFormError("");
    setIsCreateOpen(true);
  }

  async function createCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setIsSaving(true);

    try {
      const response = await fetch(`${apiUrl}/api/v1/organizations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          organization_type: "operating_company",
          industry: form.industry || null,
          website: form.website || null,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.detail ?? "Could not create company.");
      }

      const organization: Organization = await response.json();
      const newCompany: Company = [
        organization.name,
        "Unassigned",
        organization.industry ?? "Uncategorized",
        "Just now",
        "New",
        "#5ea7a1",
      ];
      setCompanyRows((current) => [newCompany, ...current]);
      setForm({ name: "", industry: "", website: "" });
      setIsCreateOpen(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not create company.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark"><span>n</span></div>
        <div className="global-search"><Icon name="search" size={17} /><span>Search across Nexus</span><kbd>⌘ K</kbd></div>
        <div className="topbar-spacer" />
        <button className="assistant-link"><Icon name="spark" size={16} />Nexus AI</button>
        <button className="top-icon" aria-label="Help"><Icon name="help" size={18} /></button>
        <button className="top-icon" aria-label="Notifications"><Icon name="bell" size={18} /></button>
        <div className="top-divider" />
        <div className="avatar">JD</div>
        <span className="profile-name">Jordan Davis</span><Icon name="chevronDown" size={14} />
      </header>

      <aside className="sidebar">
        <div className="account-mark"><div className="account-logo">N</div></div>
        <nav className="primary-nav">
          <NavItem name="activity" label="Overview" />
          <NavItem name="building" label="Companies" active />
          <NavItem name="users" label="Contacts" />
          <NavItem name="layout" label="Deals" />
          <NavItem name="clock" label="Tasks" />
        </nav>
        <div className="sidebar-bottom"><NavItem name="settings" label="Settings" /><div className="sidebar-help">?</div></div>
      </aside>

      <section className="main-content">
        <div className="page-heading"><div><p className="eyebrow">Company records</p><h1>Companies <button className="inline-chevron" aria-label="Company views"><Icon name="chevronDown" size={16} /></button></h1></div><div className="heading-actions"><button className="outline-button"><Icon name="grid" size={16} />Import</button><button className="primary-button" onClick={openCreateCompany}><Icon name="plus" size={16} />Add company</button></div></div>
        <div className="view-tabs"><button className="tab active">All companies <span>153</span></button><button className="tab">My companies <span>27</span></button><button className="tab">Recently viewed</button><button className="tab">Needs attention <span className="tab-dot" /></button><button className="add-tab" aria-label="Add view"><Icon name="plus" size={17} /></button></div>
        <div className="toolbar"><div className="table-search"><Icon name="search" size={17} /><span>Search companies</span><kbd>/</kbd></div><button className="toolbar-button"><Icon name="filter" size={16} />Filters <strong>1</strong></button><button className="toolbar-button">Sort by <Icon name="chevronDown" size={15} /></button><div className="toolbar-spacer" /><button className="view-button active" aria-label="Table view"><Icon name="layout" size={17} /></button><button className="view-button" aria-label="Grid view"><Icon name="grid" size={17} /></button><button className="view-button" aria-label="Table settings"><Icon name="settings" size={17} /></button></div>
        <div className="filter-strip"><span className="filter-label">Filtered by</span><span className="filter-chip">Company owner <b>is known</b><button aria-label="Remove filter">×</button></span><button className="add-filter"><Icon name="plus" size={14} />Add filter</button></div>

        <div className="table-card">
          <div className="table-scroll"><table><thead><tr><th className="checkbox-col"><span className="checkbox" /></th><th className="company-col">Company name <Icon name="chevronDown" size={13} /></th><th>Company owner <Icon name="chevronDown" size={13} /></th><th>Industry</th><th>Last activity <Icon name="chevronDown" size={13} /></th><th>Status</th><th className="actions-col" /></tr></thead><tbody>{companyRows.map(([company, owner, industry, activity, status, color]) => <tr key={company}><td className="checkbox-col"><span className="checkbox" /></td><td className="company-cell"><span className="company-avatar" style={{ backgroundColor: color }}>{company.charAt(0)}</span><strong>{company}</strong><Icon name="chevronRight" size={15} /></td><td>{owner}</td><td><span className="industry-pill">{industry}</span></td><td className="muted-cell">{activity}</td><td><span className={`status status-${status.toLowerCase().replace(" ", "-")}`}><i />{status}</span></td><td className="row-menu">•••</td></tr>)}</tbody></table></div>
          <footer className="table-footer"><span className="record-count">153 companies</span><div className="pagination"><button disabled>← Prev</button><button className="page-number active">1</button><button className="page-number">2</button><button>Next →</button><span className="per-page">50 per page <Icon name="chevronDown" size={13} /></span></div><button className="footer-icon" aria-label="Refresh"><Icon name="clock" size={16} /></button><button className="footer-button">Export</button></footer>
        </div>
      </section>
      {isCreateOpen && <div className="modal-backdrop" role="presentation" onMouseDown={() => setIsCreateOpen(false)}><section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="create-company-title" onMouseDown={(event) => event.stopPropagation()}><div className="modal-header"><div><p className="eyebrow">New record</p><h2 id="create-company-title">Add company</h2></div><button className="modal-close" onClick={() => setIsCreateOpen(false)} aria-label="Close">×</button></div><form onSubmit={createCompany}><label>Company name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Northstar Health" required /></label><label>Industry<input value={form.industry} onChange={(event) => setForm({ ...form, industry: event.target.value })} placeholder="e.g. Healthcare" /></label><label>Website<input type="url" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} placeholder="https://example.com" /></label>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setIsCreateOpen(false)}>Cancel</button><button type="submit" className="primary-button" disabled={isSaving}>{isSaving ? "Saving..." : "Create company"}</button></div></form></section></div>}
    </main>
  );
}
