import { useState } from "react";
import { createPortal } from "react-dom";
import { request } from "./api.js";
import PasswordInput from "./PasswordInput.jsx";

const ICONS = {
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  logout: "M12 3v8M7 6a8 8 0 1 0 10 0",
};
const Icon = ({ type }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d={ICONS[type]} />
  </svg>
);
const EMPTY = { current_password: "", new_password: "", confirm: "" };

export default function Profile({ name, onLogout, notify }) {
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => { setChanging(false); setForm(EMPTY); setError(""); };

  async function submit(e) {
    e.preventDefault();
    if (form.new_password !== form.confirm) return setError("New passwords don't match");
    setBusy(true);
    setError("");
    try {
      const data = await request("/change-password", { method: "POST", body: JSON.stringify(form) });
      localStorage.setItem("token", data.token);
      close();
      notify({ text: "Password changed" });
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  const input = (label, key, autoComplete) => (
    <label>{label}
      <PasswordInput required minLength={key === "current_password" ? undefined : 8} autoComplete={autoComplete}
        value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="profile" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon type="user" /><span>Profile</span>
      </button>
      {open && (
        <>
          <button className="shade" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="menu">
            <strong>{name}</strong>
            <button onClick={() => { setOpen(false); setChanging(true); }}><Icon type="lock" />Change password</button>
            <button className="danger" onClick={onLogout}><Icon type="logout" />Log out</button>
          </div>
        </>
      )}
      {changing && createPortal(
        <div className="overlay" onKeyDown={(e) => e.key === "Escape" && close()}>
          <form className="modal" role="dialog" aria-modal="true" aria-label="Change password" onSubmit={submit}>
            <h3>Change password</h3>
            {input("Current password", "current_password", "current-password")}
            {input("New password", "new_password", "new-password")}
            {input("Confirm new password", "confirm", "new-password")}
            {error && <p role="alert" className="danger">{error}</p>}
            <div className="actions end">
              <button type="button" onClick={close}>Cancel</button>
              <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </div>, document.body)}
    </div>
  );
}
