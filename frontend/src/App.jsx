import { useEffect, useState } from "react";
import { request } from "./api.js";
import Profile from "./Profile.jsx";

const PLATFORMS = ["LinkedIn", "Naukri", "Indeed", "Internshala", "Wellfound", "National Internship Portal", "Company Website", "Referral"];
const STATUSES = ["Applied", "Interview Call", "Interview Scheduled", "Selected", "Rejected"];
const ICONS = { Applied: "➤", "Interview Call": "☎", "Interview Scheduled": "◷", Selected: "✓", Rejected: "✕" };
const VIEWS = [
  ["dashboard", "▦", "Application Dashboard", "Dashboard"],
  ["new", "＋", "New Application", "New"],
  ["list", "☰", "Applications", "Applications"],
];
const CARDS = [
  ["Total applications", []],
  ["Applied", ["Applied"]],
  ["Interview calls", ["Interview Call", "Interview Scheduled"]],
  ["Selected", ["Selected"]],
  ["Rejected", ["Rejected"]],
];
const NO_FILTERS = { company: "", role: "", platform: "", status: [], applied_date: "" };

const today = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};
const emptyForm = () => ({ company_name: "", job_role: "", platform: "LinkedIn", customPlatform: "", status: "Applied", customStatus: "", applied_date: today() });

function Select({ label, value, options, onChange, all }) {
  return (
    <label>{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {all && <option value="">{all}</option>}
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );
}

export default function App({ name, onLogout }) {
  const [draft, setDraft] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [view, setView] = useState("dashboard");
  const [all, setAll] = useState([]);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [form, setForm] = useState(emptyForm);
  const [editId, setEditId] = useState(null);
  const [menuId, setMenuId] = useState(null);
  const [doomed, setDoomed] = useState(null); // record waiting for delete confirmation
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const load = () => request("/applications").then(setAll);

  useEffect(() => {
    load()
      .catch((e) => setToast({ error: true, text: `Could not load: ${e.message}. Is the backend running?` }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!toast || toast.error) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const close = (e) => { if (e.key === "Escape") { setMenuId(null); setDoomed(null); } };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  const field = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const filter = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));
  const used = (key) => [...new Set(all.map((a) => a[key]))].sort();
  const reset = () => { setForm(emptyForm()); setEditId(null); };
  const go = (next) => { if (editId) reset(); setMenuId(null); setView(next); window.scrollTo({ top: 0 }); };

  async function run(action, success) {
    try {
      await action();
      setToast({ text: success });
      await load();
      return true;
    } catch (e) {
      setToast({ error: true, text: e.message });
      return false;
    }
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const { customPlatform, customStatus, ...data } = form;
    if (data.platform === "Other") data.platform = customPlatform;
    if (data.status === "Other") data.status = customStatus;
    if ([data.company_name, data.job_role, data.platform, data.status].some((v) => !v.trim())) {
      return setToast({ error: true, text: "Fill in every field. Spaces alone don't count." });
    }
    setSaving(true);
    const ok = await run(
      () => request(editId ? `/applications/${editId}` : "/applications", { method: editId ? "PUT" : "POST", body: JSON.stringify(data) }),
      editId ? "Changes saved" : "Application saved");
    setSaving(false);
    if (!ok) return;
    if (editId) setView("list");
    reset();
  }

  function edit(a) {
    const knownPlatform = PLATFORMS.includes(a.platform);
    const knownStatus = STATUSES.includes(a.status);
    setEditId(a.id);
    setForm({
      company_name: a.company_name, job_role: a.job_role, applied_date: a.applied_date,
      platform: knownPlatform ? a.platform : "Other", customPlatform: knownPlatform ? "" : a.platform,
      status: knownStatus ? a.status : "Other", customStatus: knownStatus ? "" : a.status,
    });
    setMenuId(null);
    setView("new");
    window.scrollTo({ top: 0 });
  }

  function confirmDelete() {
    const a = doomed;
    setDoomed(null);
    run(() => request(`/applications/${a.id}`, { method: "DELETE" }), "Application deleted");
  }

  const setStatus = (a, status) =>
    run(() => request(`/applications/${a.id}`, { method: "PUT", body: JSON.stringify({ ...a, status }) }), `${a.company_name} marked as ${status}`);

  const term = search.trim().toLowerCase();
  const found = all.filter((a) => [a.company_name, a.job_role, a.platform, a.status].some((v) => v.toLowerCase().includes(term)));
  const filtered = all.filter((a) =>
    (!filters.company || a.company_name === filters.company) &&
    (!filters.role || a.job_role === filters.role) &&
    (!filters.platform || a.platform === filters.platform) &&
    (!filters.status.length || filters.status.includes(a.status)) &&
    (!filters.applied_date || a.applied_date === filters.applied_date));

  const input = (label, key, type = "text") => (
    <label>{label}
      <input type={type} required maxLength={100} value={form[key]} onChange={(e) => field(key)(e.target.value)} />
    </label>
  );

  const cardList = (items) => (
    <ul className="list">
      {items.map((a, i) => (
        <li key={a.id} className="panel item" style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}>
          <h3>{a.company_name}</h3>
          <button className="dots" aria-label={`Options for ${a.company_name}`} aria-expanded={menuId === a.id}
            onClick={() => setMenuId(menuId === a.id ? null : a.id)}>⋮</button>
          {menuId === a.id && (
            <>
              <button className="shade" aria-label="Close menu" onClick={() => setMenuId(null)} />
              <div className="menu">
                <button onClick={() => edit(a)}>✎ Edit</button>
                <button className="danger" onClick={() => { setDoomed(a); setMenuId(null); }}>🗑 Delete</button>
              </div>
            </>
          )}
          <p>{a.job_role}</p>
          <small>{a.platform}, applied {a.applied_date.split("-").reverse().join("/")}</small>
          <select className={"badge " + (STATUSES.includes(a.status) ? a.status.split(" ")[0] : "Custom")}
            aria-label={`Status for ${a.company_name}`} value={a.status} onChange={(e) => setStatus(a, e.target.value)}>
            {[...new Set([...STATUSES, a.status])].map((s) => <option key={s} value={s}>{ICONS[s] || "●"} {s}</option>)}
          </select>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="layout">
      <nav aria-label="Main">
        <div className="brand">Job Application Tracker</div>
        {VIEWS.map(([key, icon, label, short]) => (
          <button key={key} className={view === key ? "active" : ""} aria-current={view === key ? "page" : undefined} onClick={() => go(key)}>
            <span aria-hidden="true">{icon}</span>
            <span className="long">{label}</span><span className="short">{short}</span>
          </button>
        ))}
        <Profile name={name} onLogout={onLogout} notify={setToast} />
      </nav>

      <main key={view}>
        <h1>{editId && view === "new" ? "Edit application" : VIEWS.find((v) => v[0] === view)[2]}</h1>
        {loading && <p>Loading…</p>}

        {view === "dashboard" && (
          <>
            <form className="searchbar" onSubmit={(e) => { e.preventDefault(); setSearch(draft); }}>
              <input type="search" aria-label="Search applications" placeholder="Search company, role, platform or status"
                value={draft} onChange={(e) => { setDraft(e.target.value); if (!e.target.value) setSearch(""); }} />
              <button className="primary">Search</button>
            </form>
            <section className="cards">
              {CARDS.map(([label, status]) => (
                <button key={label} className="card" onClick={() => { setFilters({ ...NO_FILTERS, status }); go("list"); }}>
                  <strong>{found.filter((a) => !status.length || status.includes(a.status)).length}</strong>{label}
                </button>
              ))}
            </section>
            {term && (
              <>
                <p>{found.length} result{found.length === 1 ? "" : "s"} for “{search.trim()}”. Counts above show these results.</p>
                {cardList(found)}
              </>
            )}
          </>
        )}

        {view === "new" && (
          <form className="panel grid" onSubmit={save}>
            {input("Company name", "company_name")}
            {input("Job role", "job_role")}
            <Select label="Platform" value={form.platform} options={[...PLATFORMS, "Other"]} onChange={field("platform")} />
            {form.platform === "Other" && input("Platform name", "customPlatform")}
            <Select label="Status" value={form.status} options={[...STATUSES, "Other"]} onChange={field("status")} />
            {form.status === "Other" && input("Custom status", "customStatus")}
            {input("Date of application", "applied_date", "date")}
            <div className="actions end">
              {editId && <button type="button" onClick={() => go("list")}>Cancel</button>}
              <button className="primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </div>
          </form>
        )}

        {view === "list" && (
          <>
            <div className="toolbar">
              <button className={showFilters ? "primary" : ""} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
                ⚙ Filters
              </button>
              <span>{filtered.length} of {all.length} shown</span>
            </div>
            <div className={showFilters ? "drawer open" : "drawer"}>
              <div><div className="panel grid">
                <Select label="Company" all="All companies" value={filters.company} options={used("company_name")} onChange={filter("company")} />
                <Select label="Job role" all="All roles" value={filters.role} options={used("job_role")} onChange={filter("role")} />
                <Select label="Platform" all="All platforms" value={filters.platform} options={used("platform")} onChange={filter("platform")} />
                <Select label="Status" all="All statuses"
                  value={filters.status.length > 1 ? "Any interview" : filters.status[0] || ""}
                  options={[...new Set([...(filters.status.length > 1 ? ["Any interview"] : filters.status), ...used("status")])]}
                  onChange={(v) => v !== "Any interview" && filter("status")(v ? [v] : [])} />
                <label>Applied on
                  <input type="date" value={filters.applied_date} onChange={(e) => filter("applied_date")(e.target.value)} />
                </label>
                <button onClick={() => setFilters(NO_FILTERS)}>Clear all</button>
              </div></div>
            </div>
            {!loading && !filtered.length && (
              <p className="empty">{all.length ? "No applications match these filters." : "No applications yet. Add one from New Application."}</p>
            )}
            {cardList(filtered)}
          </>
        )}
      </main>

      {toast && (
        <div role="status" className={toast.error ? "toast error" : "toast"}>
          {toast.error ? "⚠" : "✓"} {toast.text}
          <button aria-label="Dismiss" onClick={() => setToast(null)}>✕</button>
        </div>
      )}

      {doomed && (
        <div className="overlay">
          <div className="modal" role="alertdialog" aria-modal="true" aria-label="Confirm delete">
            <h3>Delete this application?</h3>
            <p>{doomed.job_role} at {doomed.company_name} will be removed.</p>
            <div className="actions end">
              <button autoFocus onClick={() => setDoomed(null)}>Cancel</button>
              <button className="primary" onClick={confirmDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
