import { useEffect, useRef, useState } from "react";
import App from "./App.jsx";
import PasswordInput from "./PasswordInput.jsx";
import { request } from "./api.js";

const saved = () => localStorage.getItem("token") && { name: localStorage.getItem("name") };
const TITLES = { login: "Log in", signup: "Create your account", forgot: "Forgot password", reset: "Reset password" };
const BUTTONS = { login: "Log in", signup: "Sign up", forgot: "Send code", reset: "Save new password" };
const EMPTY = { username: "", email: "", password: "", otp: "" };

export default function Root() {
  const [user, setUser] = useState(saved);
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleId, setGoogleId] = useState("");
  const googleBox = useRef(null);

  const switchTo = (next) => { setMode(next); setError(""); setNote(""); setForm((f) => ({ ...f, password: "", otp: "" })); };

  function signIn(data) {
    localStorage.setItem("token", data.token);
    localStorage.setItem("name", data.name);
    setForm(EMPTY);
    setMode("login");
    setNote("");
    setUser({ name: data.name });
  }

  async function send(path, body) {
    setBusy(true);
    setError("");
    try {
      const data = await request(path, { method: "POST", body: JSON.stringify(body) });
      if (data.token) signIn(data);
      else { setMode("reset"); setNote(`${data.message}. Check your inbox and spam folder.`); }
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  useEffect(() => {
    if (!user) request("/config").then((c) => setGoogleId(c.google_client_id))
      .catch(() => setError("Cannot reach the server. Is the backend running?"));
  }, [user]);

  const social = mode === "login" || mode === "signup";

  useEffect(() => {
    if (user || !googleId || !social) return;
    const draw = () => {
      if (!googleBox.current) return;
      window.google.accounts.id.initialize({ client_id: googleId, callback: (r) => send("/google", { credential: r.credential }) });
      window.google.accounts.id.renderButton(googleBox.current, { theme: "filled_blue", shape: "pill", size: "large", text: "signin_with", width: Math.min(400, googleBox.current.offsetWidth) });
    };
    if (window.google) return draw();
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = draw;
    document.head.appendChild(script);
  }, [user, googleId, mode]);

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("name");
    window.google?.accounts.id.disableAutoSelect();
    setUser(null);
  }

  if (user) return <App name={user.name} onLogout={logout} />;

  function submit(e) {
    e.preventDefault();
    const { email, password, otp } = form;
    if (mode === "login") send("/login", { username: email, password });
    if (mode === "signup") send("/register", { email, password });
    if (mode === "forgot") send("/forgot", { email });
    if (mode === "reset") send("/reset", { email, otp, password });
  }

  const input = (label, key, props) => {
    const Field = props.type === "password" ? PasswordInput : "input";
    return (
      <label>{label}
        <Field required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
      </label>
    );
  };

  return (
    <div className="auth">
      <form key={mode} className="modal" onSubmit={submit}>
        <div className="brand">Job Application Tracker</div>
        <h2>{TITLES[mode]}</h2>
        {note && <p role="status">{note}</p>}
        {mode !== "reset" && input("Email", "email", { type: "email", autoComplete: "email" })}
        {mode === "reset" && input("6-digit code", "otp", { inputMode: "numeric", autoComplete: "one-time-code", pattern: "[0-9]{6}", maxLength: 6 })}
        {mode !== "forgot" && input(mode === "reset" ? "New password" : "Password", "password", { type: "password", minLength: mode === "login" ? undefined : 8, autoComplete: mode === "login" ? "current-password" : "new-password" })}
        {error && <p role="alert" className="danger">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Please wait…" : BUTTONS[mode]}</button>
        {social && (googleId
          ? <div ref={googleBox} className="google" />
          : <button type="button" onClick={() => setError("Google sign-in needs GOOGLE_CLIENT_ID in backend/.env. See the README.")}><b>G</b> Sign in with Google</button>)}
        {mode === "reset" && <button type="button" className="link" onClick={() => switchTo("forgot")}>Send a new code</button>}
        <div className="links">
          {mode === "login" && <button type="button" className="link" onClick={() => switchTo("forgot")}>Forgot password?</button>}
          <button type="button" className="link" onClick={() => switchTo(mode === "login" ? "signup" : "login")}>
            {mode === "login" ? "Create new account" : "Back to log in"}
          </button>
        </div>
      </form>
    </div>
  );
}
