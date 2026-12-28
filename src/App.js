/* eslint-disable */
import React, { useState, useEffect, createContext, useContext } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { HelmetProvider, Helmet } from "react-helmet-async";
import BlogLocumGuide from "./pages/BlogLocumGuide";
import CalendarSubscribe from "./CalendarSubscribe";

// ── Fonts ─────────────────────────────────────────────────────────────────────
const FONTS = `@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,700;0,900;1,700&family=Outfit:wght@300;400;500;600;700&display=swap');`;

// ── Design tokens ─────────────────────────────────────────────────────────────
const T = {
  bg:"#0E0F13", bgCard:"#16181F", bgHover:"#1C1F28",
  border:"#252830", borderHi:"#343847",
  amber:"#F0A500", amberDim:"#3D2D00", amberText:"#FFD166",
  mint:"#00E5B0", mintDim:"#003D30", mintText:"#5FFFD8",
  coral:"#FF5C5C", coralDim:"#3D1515",
  lavender:"#9D8FFF", lavDim:"#1E1A3D",
  white:"#F5F6FA", dim:"#8B8FA8", dimmer:"#545770",
  stripe:"#635BFF",
};

const SHIFT_BADGE = {
  Emergency:{ bg:T.coralDim, color:T.coral,    border:"#5C2020", dot:T.coral },
  Standard: { bg:T.mintDim,  color:T.mintText,  border:"#0A5040", dot:T.mint },
  Weekend:  { bg:T.lavDim,   color:T.lavender,  border:"#2A2560", dot:T.lavender },
};

// ── Listing fees ──────────────────────────────────────────────────────────────
// A listing fee is charged per calendar day the shift is advertised for.
// There are no bundles and no volume discounts: total = daily rate × days.
// Evening shifts have been folded into Standard.
const DAILY_RATE = {
  Standard: 9,
  Weekend: 14,
  Emergency: 19,
};

const SHIFT_TYPES = ["Standard", "Weekend", "Emergency"];

const getDayCount = (start, end) => {
  if (!start) return 0;
  const s = new Date(start + "T00:00:00");
  const e = new Date((end || start) + "T00:00:00");
  if (isNaN(s) || isNaN(e) || e < s) return 0;
  return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
};

const getListingTotal = (days, type) => {
  const rate = DAILY_RATE[type] || DAILY_RATE.Standard;
  return rate * Math.max(0, days);
};

const isLiveShift = (s) => {
  if (s.status !== "active") return false;
  const today = new Date(); today.setHours(0,0,0,0);
  const endDate = new Date((s.date_to || s.shift_date) + "T00:00:00");
  return endDate >= today;
};

const fmtAud = (n) => `$${n} AUD`;

// ── iOS App Store build detection ─────────────────────────────────────────────
// The iOS wrapper marks itself two ways: it injects window.__SS_IOS_APP = true at
// document start and appends "ScriptShiftiOS" to the user agent.
// App Store guideline 3.1.1: the iOS build must not show prices, take payment, or
// point users to an external way to pay. Everything price- or payment-related is
// therefore hidden when IS_IOS_APP is true. Web and Android are unaffected.
const IS_IOS_APP = (() => {
  try {
    return typeof window !== "undefined" &&
      (window.__SS_IOS_APP === true || /ScriptShiftiOS/i.test(navigator.userAgent || ""));
  } catch (e) { return false; }
})();

// Detect shift type from the start date — weekend, or emergency if within 2 days.
const detectShiftType = (dateStr) => {
  if (!dateStr) return null;
  const [year, month, day] = dateStr.split("-").map(Number);
  const d = new Date(year, month - 1, day); // local time, no UTC conversion
  const dayOfWeek = d.getDay(); // 0=Sun, 6=Sat
  if (dayOfWeek === 0 || dayOfWeek === 6) return "Weekend";
  const today = new Date(); today.setHours(0,0,0,0);
  const diffDays = Math.round((d - today) / (1000*60*60*24));
  if (diffDays >= 0 && diffDays <= 2) return "Emergency";
  return null;
};

// ── Supabase client (lightweight fetch-based) ─────────────────────────────────
const SUPA_URL  = "https://ageszwwbtawphfmtmrfj.supabase.co";
const SUPA_KEY  = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFnZXN6d3didGF3cGhmbXRtcmZqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxMjM0MzgsImV4cCI6MjA5NTY5OTQzOH0.YkPqcazPk11CoCecf1m9LCIU9zXIH96XnIDtvRyZVWE";

const supaHeaders = (token) => ({
  "Content-Type": "application/json",
  "apikey": SUPA_KEY,
  "Authorization": `Bearer ${token || SUPA_KEY}`,
});

const supaSignUp = async ({ email, password, fullName, ahpra, phone, software, regions, minRate, openToTravel, marketingOptIn = false, role = "pharmacist" }) => {
  const res = await fetch(`${SUPA_URL}/auth/v1/signup`, {
    method:"POST",
    headers:{ "Content-Type":"application/json", "apikey":SUPA_KEY },
    body: JSON.stringify({
      email, password,
      options: { emailRedirectTo: "https://www.scriptshiftwa.com.au/browse" },
      data: role === "roster_manager"
        ? { full_name:fullName, phone, role:"roster_manager", marketing_opt_in:marketingOptIn }
        : { full_name:fullName, ahpra_number:ahpra, phone, software, role:"pharmacist", regions, min_rate:minRate, open_to_travel:openToTravel, marketing_opt_in:marketingOptIn }
    })
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || data.msg);
  return data;
};

const supaSignIn = async ({ email, password }) => {
  const res = await fetch(`${SUPA_URL}/auth/v1/token?grant_type=password`, {
    method:"POST",
    headers:{ "Content-Type":"application/json", "apikey":SUPA_KEY },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (data.error || data.error_description) throw new Error(data.error_description || data.error);
  return data;
};

const supaSignOut = async (token) => {
  await fetch(`${SUPA_URL}/auth/v1/logout`, {
    method:"POST",
    headers: supaHeaders(token),
  });
};

const supaUpdateProfile = async (token, userId, updates) => {
  await fetch(`${SUPA_URL}/rest/v1/profiles?id=eq.${userId}`, {
    method:"PATCH",
    headers:{ ...supaHeaders(token), "Prefer":"return=minimal" },
    body: JSON.stringify(updates),
  });
};

// Change a shift's status and confirm the database actually accepted it.
// Throws a readable error if the request fails or no row was updated
// (e.g. a check constraint rejects the value, or RLS blocks the change).
const updateShiftStatus = async (token, shiftId, status) => {
  const res = await fetch(`${SUPA_URL}/rest/v1/shifts?id=eq.${shiftId}`, {
    method: "PATCH",
    headers: { ...supaHeaders(token), "Prefer": "return=representation" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try { const d = await res.json(); msg = d.message || d.hint || msg; } catch(e) {}
    throw new Error(msg);
  }
  const rows = await res.json().catch(() => []);
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("The shift wasn't updated. You may not have permission to change it.");
  }
  return rows[0];
};

const fmt12 = (t) => { const [h,m]=t.split(":"); const hr=+h; return `${hr>12?hr-12:hr||12}:${m}${hr>=12?"pm":"am"}`; };

// ── AUTH MODAL ────────────────────────────────────────────────────────────────
function AuthModal({ onClose, onSuccess }) {
  const appCtx = useApp();
  const initialRole = (appCtx && appCtx.pendingRole) || "pharmacist";
  const [mode, setMode] = useState(initialRole === "roster_manager" ? "signup" : "signin");
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    email:"", password:"", confirmPassword:"",
    fullName:"", phone:"", ahpra:"",
    software:[], minRate:"60", regions:[], openToTravel:false,
    marketingOptIn:false,
    role:initialRole,
  });

  const set = k => e => setForm(p=>({...p,[k]:e.target.value}));
  const toggle = (k, val) => setForm(p => {
    const arr = p[k];
    return {...p,[k]: arr.includes(val) ? arr.filter(x=>x!==val) : [...arr,val]};
  });

  const handleSignIn = async () => {
    if (!form.email || !form.password) { setError("Please enter your email and password."); return; }
    setLoading(true); setError("");
    try {
      const data = await supaSignIn({ email:form.email, password:form.password });
      try {
        localStorage.setItem("ss_token", data.access_token);
        localStorage.setItem("ss_user", JSON.stringify(data.user));
        if (data.refresh_token) localStorage.setItem("ss_refresh_token", data.refresh_token);
      } catch(e) {}
      onSuccess(data);
    } catch(e) { setError(e.message); }
    setLoading(false);
  };

  const handleSignUpStep1 = () => {
    if (!form.fullName || !form.email || !form.password) { setError("Please fill in all required fields."); return; }
    if (form.password.length < 8) { setError("Password must be at least 8 characters."); return; }
    if (form.password !== form.confirmPassword) { setError("Passwords do not match."); return; }
    setError("");
    if (form.role === "roster_manager") { handleSignUpFinal(); return; }
    setStep(2);
  };

  const handleSignUpStep2 = () => {
    if (!form.ahpra) { setError("AHPRA number is required for verification."); return; }
    const ahpraPattern = /^PHA\d{10}$/;
    if (!ahpraPattern.test(form.ahpra.trim().toUpperCase())) {
      setError("AHPRA number must be in the format PHA followed by 10 digits (e.g. PHA0001234567)."); return;
    }
    setError(""); setStep(3);
  };

  const insertProfile = async (userId, token) => {
    const payload = form.role === "roster_manager" ? {
      id: userId,
      full_name: form.fullName,
      phone: form.phone,
      role: "roster_manager",
      email: form.email,
    } : {
      id: userId,
      full_name: form.fullName,
      ahpra_number: form.ahpra.trim().toUpperCase(),
      phone: form.phone,
      software: form.software.join(", "),
      role: "pharmacist",
      min_rate: form.minRate,
      regions: form.regions.join(", "),
      open_to_travel: form.openToTravel,
      email: form.email,
    };
    const patchRes = await fetch(`${SUPA_URL}/rest/v1/profiles?id=eq.${userId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPA_KEY,
        "Authorization": `Bearer ${token}`,
        "Prefer": "return=minimal",
      },
      body: JSON.stringify(payload),
    });
    if (patchRes.status === 404 || patchRes.status === 406) {
      await fetch(`${SUPA_URL}/rest/v1/profiles`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPA_KEY,
          "Authorization": `Bearer ${token}`,
          "Prefer": "return=minimal",
        },
        body: JSON.stringify(payload),
      });
    }
  };

  const pollForSession = (savedForm) => {
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${SUPA_URL}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "apikey": SUPA_KEY },
          body: JSON.stringify({ email: savedForm.email, password: savedForm.password }),
        });
        const data = await res.json();
        if (data.access_token) {
          clearInterval(interval);
          localStorage.setItem("ss_token", data.access_token);
          localStorage.setItem("ss_user", JSON.stringify(data.user));
          if (data.user?.id) await insertProfile(data.user.id, data.access_token);
          onSuccess(data);
        }
      } catch(e) {}
    }, 3000);
    setTimeout(() => clearInterval(interval), 600000);
  };

  const handleSignUpFinal = async () => {
    if (form.role !== "roster_manager" && form.regions.length === 0) { setError("Please select at least one region."); return; }
    setLoading(true); setError("");
    try {
      const data = await supaSignUp({
        email: form.email, password: form.password,
        fullName: form.fullName, ahpra: form.ahpra,
        phone: form.phone,
        software: form.software.join(", "),
        regions: form.regions.join(", "),
        minRate: form.minRate,
        openToTravel: form.openToTravel,
        marketingOptIn: form.marketingOptIn,
        role: form.role,
      });
      if (data.access_token) {
        localStorage.setItem("ss_token", data.access_token);
        localStorage.setItem("ss_user", JSON.stringify(data.user));
        if (data.user?.id) await insertProfile(data.user.id, data.access_token);
        onSuccess(data);
      } else {
        const savedForm = { email: form.email, password: form.password };
        pollForSession(savedForm);
        onSuccess({ needsConfirmation: true, email: form.email });
      }
    } catch(e) { setError(e.message); }
    setLoading(false);
  };

  const s = {
    overlay: { position:"fixed",inset:0,background:"rgba(5,6,10,0.9)",backdropFilter:"blur(8px)",zIndex:300,display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"20px 20px",overflowY:"auto" },
    box: { background:T.bgCard,border:`1px solid ${T.borderHi}`,borderRadius:20,padding:"16px 20px",maxWidth:480,width:"100%",boxShadow:"0 32px 80px rgba(0,0,0,0.6)",animation:"fadeUp 0.3s ease",position:"relative",margin:"auto",maxHeight:"90vh",overflowY:"auto" },
    title: { fontFamily:"'Playfair Display',serif",fontSize:24,color:T.white,marginBottom:4 },
    sub: { fontSize:14,color:T.dim,marginBottom:12,lineHeight:1.6 },
    tabs: { display:"flex",background:T.bg,borderRadius:10,padding:4,marginBottom:12,gap:4 },
    tab: (a) => ({ flex:1,padding:"8px 0",borderRadius:8,border:"none",background:a?T.bgCard:"transparent",color:a?T.white:T.dim,fontWeight:a?600:400,fontSize:14,cursor:"pointer",fontFamily:"'Outfit',sans-serif",boxShadow:a?"0 1px 4px rgba(0,0,0,0.3)":"none",transition:"all 0.15s" }),
    label: { fontSize:11,fontWeight:700,color:T.dimmer,letterSpacing:0.8,textTransform:"uppercase",display:"block",marginBottom:6 },
    input: { width:"100%",background:T.bg,border:`1px solid ${T.border}`,borderRadius:8,padding:"10px 14px",fontSize:14,color:T.white,fontFamily:"'Outfit',sans-serif",outline:"none",boxSizing:"border-box",marginBottom:10 },
    err: { background:T.coralDim,border:`1px solid ${T.coral}`,borderRadius:8,padding:"10px 14px",fontSize:13,color:T.coral,marginBottom:10 },
    btn: (bg) => ({ width:"100%",padding:"12px 0",borderRadius:10,border:"none",background:loading?"#4A5568":bg,color:bg===T.amber?"#000":T.white,fontSize:14,fontWeight:700,cursor:loading?"not-allowed":"pointer",fontFamily:"'Outfit',sans-serif",marginTop:4,transition:"opacity 0.15s" }),
    stepIndicator: { display:"flex",gap:8,justifyContent:"center",marginBottom:12 },
    stepDot: (active,done) => ({ width:done?24:8,height:8,borderRadius:4,background:done?T.mint:active?T.amber:T.border,transition:"all 0.3s ease" }),
    chipRow: { display:"flex",flexWrap:"wrap",gap:8,marginBottom:10 },
    chip: (sel) => ({ padding:"6px 14px",borderRadius:20,border:`1px solid ${sel?T.mint:T.border}`,background:sel?"rgba(0,229,176,0.1)":"transparent",color:sel?T.mintText:T.dim,fontSize:12,fontWeight:sel?700:400,cursor:"pointer",fontFamily:"'Outfit',sans-serif",transition:"all 0.15s" }),
    twoCol: { display:"grid",gridTemplateColumns:"1fr 1fr",gap:14 },
    closeBtn: { position:"absolute",top:16,right:16,background:"none",border:"none",fontSize:20,color:T.dimmer,cursor:"pointer" },
    backBtn: { background:"transparent",border:`1px solid ${T.border}`,color:T.dim,borderRadius:8,padding:"10px 0",fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif",width:"100%",marginBottom:10 },
    infoBox: { background:T.bg,borderRadius:10,padding:"12px 16px",marginBottom:10,border:`1px solid ${T.border}`,fontSize:13,color:T.dim,lineHeight:1.6 },
  };

  const SOFTWARE_OPTIONS = ["Fred Dispense","Minfos","LOTS","Corum Health","Other"];
  const REGION_OPTIONS   = ["Perth Metro","Pilbara","Kimberley","Goldfields","Wheatbelt","South West","Great Southern"];

  return (
    <div style={s.overlay} onClick={onClose}>
      <div style={s.box} onClick={e=>e.stopPropagation()}>
        <button style={s.closeBtn} onClick={onClose}>✕</button>
        <div style={s.tabs}>
          <button style={s.tab(mode==="signin")} onClick={()=>{setMode("signin");setStep(1);setError("");}}>Sign In</button>
          <button style={s.tab(mode==="signup")} onClick={()=>{setMode("signup");setStep(1);setError("");}}>Register</button>
        </div>

        {mode==="signin" && <>
          <div style={s.title}>Welcome back</div>
          <div style={s.sub}>Sign in to browse and apply for shifts across WA.</div>
          {error && <div style={s.err}>⚠ {error}</div>}
          <label style={s.label}>Email</label>
          <input style={s.input} type="email" placeholder="you@email.com" value={form.email} onChange={set("email")} />
          <label style={s.label}>Password</label>
          <input style={s.input} type="password" placeholder="Your password" value={form.password} onChange={set("password")}
            onKeyDown={e=>e.key==="Enter"&&handleSignIn()} />
          <button style={s.btn(T.amber)} onClick={handleSignIn} disabled={loading}>
            {loading ? "Signing in…" : "Sign In →"}
          </button>
          <div style={{textAlign:"center",marginTop:14,fontSize:13,color:T.dim}}>
            Don't have an account?{" "}
            <span style={{color:T.amber,cursor:"pointer"}} onClick={()=>{setMode("signup");setError("");}}>Register here</span>
          </div>
        </>}

        {mode==="signup" && <>
          {form.role==="pharmacist" && (
            <div style={s.stepIndicator}>
              {[1,2,3].map(n=><div key={n} style={s.stepDot(step===n, step>n)}/>)}
            </div>
          )}

          {step===1 && <>
            <div style={s.title}>Create your account</div>
            <div style={s.sub}>{form.role==="roster_manager" ? "Your login details" : "Step 1 of 3 — Your login details"}</div>
            {error && <div style={s.err}>⚠ {error}</div>}
            <label style={s.label}>I am registering as *</label>
            <div style={s.chipRow}>
              <div style={s.chip(form.role==="pharmacist")} onClick={()=>setForm(p=>({...p,role:"pharmacist"}))}>💊 Pharmacist</div>
              {!IS_IOS_APP && <div style={s.chip(form.role==="roster_manager")} onClick={()=>setForm(p=>({...p,role:"roster_manager"}))}>📋 HR Manager</div>}
            </div>
            {form.role==="roster_manager" && (
              <div style={s.infoBox}>
                HR managers post shifts and book locums on behalf of pharmacy owners. No AHPRA number needed — after you register, the pharmacy owner links your account to their pharmacy.
              </div>
            )}
            <label style={s.label}>Full Name *</label>
            <input style={s.input} placeholder="Sarah Chen" value={form.fullName} onChange={set("fullName")} />
            <label style={s.label}>Email Address *</label>
            <input style={s.input} type="email" placeholder="sarah@email.com" value={form.email} onChange={set("email")} />
            <div style={s.twoCol}>
              <div>
                <label style={s.label}>Password *</label>
                <input style={s.input} type="password" placeholder="Min 8 characters" value={form.password} onChange={set("password")} />
              </div>
              <div>
                <label style={s.label}>Confirm Password *</label>
                <input style={s.input} type="password" placeholder="Repeat password" value={form.confirmPassword} onChange={set("confirmPassword")} />
              </div>
            </div>
            <label style={s.label}>Phone Number</label>
            <input style={s.input} type="tel" placeholder="04XX XXX XXX" value={form.phone} onChange={set("phone")} />
            <label style={{ display:"flex",alignItems:"flex-start",gap:10,cursor:"pointer",margin:"2px 0 12px" }}>
              <input type="checkbox" checked={form.marketingOptIn}
                onChange={e=>setForm(p=>({...p,marketingOptIn:e.target.checked}))}
                style={{ accentColor:T.amber,width:16,height:16,marginTop:2,flexShrink:0 }} />
              <span style={{ fontSize:13,color:T.white,lineHeight:1.5 }}>
                Send me ScriptShift news and tips
                <span style={{ display:"block",fontSize:11,color:T.dimmer }}>Optional. Unsubscribe any time. Account and shift emails are sent either way.</span>
              </span>
            </label>
            <button style={s.btn(form.role==="roster_manager"?T.mint:T.amber)} onClick={handleSignUpStep1} disabled={loading}>
              {form.role==="roster_manager" ? (loading ? "Creating account…" : "✓ Create My Account") : "Continue →"}
            </button>
          </>}

          {step===2 && <>
            <div style={s.title}>Professional details</div>
            <div style={s.sub}>Step 2 of 3 — Your pharmacy credentials</div>
            {error && <div style={s.err}>⚠ {error}</div>}
            <div style={s.infoBox}>
              🔒 Your AHPRA number is stored securely and displayed to pharmacy owners so they can verify your registration before confirming a shift.
            </div>
            <label style={s.label}>AHPRA Registration Number *</label>
            <input
              style={{...s.input, borderColor: form.ahpra && !/^PHA\d{10}$/.test(form.ahpra.trim().toUpperCase()) ? T.coral : form.ahpra && /^PHA\d{10}$/.test(form.ahpra.trim().toUpperCase()) ? T.mint : s.input.borderColor }}
              placeholder="PHA0001234567"
              value={form.ahpra}
              onChange={e => setForm(p=>({...p, ahpra: e.target.value.toUpperCase()}))}
              maxLength={13}
            />
            {form.ahpra && !/^PHA\d{10}$/.test(form.ahpra.trim()) && (
              <div style={{fontSize:12, color:T.coral, marginTop:-12, marginBottom:12}}>
                ⚠ Must be PHA followed by exactly 10 digits
              </div>
            )}
            {form.ahpra && /^PHA\d{10}$/.test(form.ahpra.trim()) && (
              <div style={{fontSize:12, color:T.mint, marginTop:-12, marginBottom:12}}>
                ✓ Valid AHPRA format
              </div>
            )}
            <label style={s.label}>Dispensing Software (select all you know)</label>
            <div style={s.chipRow}>
              {SOFTWARE_OPTIONS.map(sw=>(
                <div key={sw} style={s.chip(form.software.includes(sw))} onClick={()=>toggle("software",sw)}>{sw}</div>
              ))}
            </div>
            <button style={s.backBtn} onClick={()=>{setStep(1);setError("");}}>← Back</button>
            <button style={s.btn(T.amber)} onClick={handleSignUpStep2}>Continue →</button>
          </>}

          {step===3 && <>
            <div style={s.title}>Your preferences</div>
            <div style={s.sub}>Step 3 of 3 — Where and how you want to work</div>
            {error && <div style={s.err}>⚠ {error}</div>}
            <label style={s.label}>Available regions (select all that apply) *</label>
            <div style={s.chipRow}>
              {REGION_OPTIONS.map(r=>(
                <div key={r} style={s.chip(form.regions.includes(r))} onClick={()=>toggle("regions",r)}>{r}</div>
              ))}
            </div>
            <label style={s.label}>Minimum hourly rate (AUD)</label>
            <input style={s.input} type="number" placeholder="60" value={form.minRate} onChange={set("minRate")} />
            <label style={{...s.label,display:"flex",alignItems:"center",gap:10,cursor:"pointer",textTransform:"none",letterSpacing:0}}>
              <input type="checkbox" checked={form.openToTravel} onChange={e=>setForm(p=>({...p,openToTravel:e.target.checked}))} style={{accentColor:T.mint,width:16,height:16}} />
              <span style={{fontSize:14,color:T.white,fontWeight:400}}>Open to regional travel and accommodation</span>
            </label>
            <div style={{height:16}}/>
            <button style={s.backBtn} onClick={()=>{setStep(2);setError("");}}>← Back</button>
            <button style={s.btn(T.mint)} onClick={handleSignUpFinal} disabled={loading}>
              {loading ? "Creating account…" : "✓ Create My Account"}
            </button>
            <div style={{textAlign:"center",marginTop:12,fontSize:11,color:T.dimmer}}>
              By registering you agree to ScriptShift WA's terms of service. Your data is stored securely via Supabase.
            </div>
          </>}
        </>}
      </div>
    </div>
  );
}

// ── SHIFT CARD ────────────────────────────────────────────────────────────────
function ShiftCard({ shift, applied, onApply, user, token, animDelay, onWithdraw, onMarkFilled }) {
  const badge = SHIFT_BADGE[shift.type] || SHIFT_BADGE.Standard;
  const [hovered, setHovered] = useState(false);

  return (
    <div onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)}
      style={{ background:hovered?T.bgHover:T.bgCard, border:`1px solid ${hovered?T.borderHi:T.border}`, borderRadius:12, padding:"22px 22px 18px", transition:"all 0.18s ease", transform:hovered?"translateY(-2px)":"translateY(0)", boxShadow:hovered?`0 12px 40px rgba(0,0,0,0.4), 0 0 0 1px ${badge.border}`:"none", animation:`fadeUp 0.4s ease ${animDelay}s both`, position:"relative", overflow:"hidden" }}>
      <div style={{ position:"absolute",top:0,left:0,right:0,height:2, background:applied?T.mint:badge.dot, opacity:hovered?1:0.5, transition:"opacity 0.18s" }}/>
      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14 }}>
        <div style={{ flex:1,paddingRight:12 }}>
          <div style={{ fontFamily:"'Outfit',sans-serif",fontWeight:700,fontSize:15,color:T.white,lineHeight:1.3,marginBottom:4 }}>{shift.pharmacy_name}</div>
          <div style={{ fontSize:12,color:T.dim,display:"flex",alignItems:"center",gap:5 }}><span style={{opacity:0.6}}>◉</span>{shift.location}</div>
        </div>
        <div style={{ display:"flex",flexDirection:"column",alignItems:"flex-end",gap:6 }}>
          <span style={{ fontSize:11,fontWeight:700,padding:"3px 9px",borderRadius:20,background:badge.bg,color:badge.color,border:`1px solid ${badge.border}`,letterSpacing:0.5,textTransform:"uppercase" }}>{shift.type}</span>
          <span style={{ fontSize:11,fontWeight:600,padding:"2px 8px",borderRadius:6, background:shift.region==="Regional"?T.amberDim:"rgba(255,255,255,0.05)", color:shift.region==="Regional"?T.amberText:T.dim }}>{shift.region}</span>
        </div>
      </div>
      <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"7px 10px",marginBottom:14 }}>
        {[["📅",shift.shift_date],["⏱",`${fmt12(shift.start_time)}–${fmt12(shift.end_time)}`],["💻",shift.software],shift.notes?["📋",shift.notes]:null].filter(Boolean).map(([icon,val])=>(
          <div key={val} style={{ display:"flex",alignItems:"center",gap:6,fontSize:12,color:T.dim }}>
            <span style={{fontSize:10}}>{icon}</span><span style={{color:T.white,opacity:0.75}}>{val}</span>
          </div>
        ))}
      </div>
      {(shift.travel_paid||shift.accommodation) && (
        <div style={{ display:"flex",gap:6,marginBottom:14 }}>
          {shift.travel_paid && <span style={{ fontSize:11,fontWeight:600,padding:"3px 9px",borderRadius:6,background:"rgba(0,229,176,0.08)",color:T.mintText,border:`1px solid rgba(0,229,176,0.15)` }}>✈ Travel included</span>}
          {shift.accommodation && <span style={{ fontSize:11,fontWeight:600,padding:"3px 9px",borderRadius:6,background:"rgba(0,229,176,0.08)",color:T.mintText,border:`1px solid rgba(0,229,176,0.15)` }}>🏨 Accommodation</span>}
        </div>
      )}
      <div style={{ fontFamily:"'Playfair Display',serif",fontWeight:700,fontSize:24,color:T.white,lineHeight:1 }}><span style={{fontSize:13,fontWeight:400,color:T.dim}}>From </span>${shift.rate}<span style={{fontSize:13,fontWeight:400,color:T.dim}}>/hr</span></div>
      <div style={{ fontSize:11,color:T.dimmer,marginTop:3,marginBottom:14 }}>{shift.posted} · {shift.applicant_count} {shift.applicant_count===1?"applicant":"applicants"}</div>
      <div style={{ paddingTop:14,borderTop:`1px solid ${T.border}` }}>
        {user && user.id === shift.owner_id ? (
          <div>
            <div style={{ textAlign:"center",padding:"4px 0 10px",fontSize:13,color:T.amber,fontWeight:700 }}>
              👁 {shift.applicant_count || 0} applicant{shift.applicant_count !== 1 ? "s" : ""} — check Applications tab
            </div>
            <div style={{ display:"flex",gap:8 }}>
              <button onClick={()=>onMarkFilled && onMarkFilled(shift.id)}
                style={{ flex:1,background:T.mintDim,color:T.mintText,border:`1px solid ${T.mint}`,borderRadius:7,padding:"8px 0",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
                ✓ Mark as Filled
              </button>
              <button onClick={()=>onWithdraw && onWithdraw(shift.id)}
                style={{ flex:1,background:T.coralDim,color:T.coral,border:`1px solid ${T.coral}`,borderRadius:7,padding:"8px 0",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
                ✕ Withdraw
              </button>
            </div>
          </div>
        ) : (
          <button onClick={()=>onApply(shift)}
            style={{ width:"100%", background:applied?T.mintDim:"transparent", color:applied?T.mintText:T.amber, border:`1.5px solid ${applied?T.mint:T.amber}`, borderRadius:8, padding:"10px 0", fontSize:13, fontWeight:700, cursor:"pointer", fontFamily:"'Outfit',sans-serif", transition:"all 0.15s" }}>
            {applied ? "✓ Applied" : user ? "Apply for this shift →" : "Sign in to Apply →"}
          </button>
        )}
      </div>
    </div>
  );
}

// ── APPLY MODAL ───────────────────────────────────────────────────────────────
function ApplyModal({ shift, onClose, onConfirm }) {
  const [msg, setMsg] = useState("");
  const badge = SHIFT_BADGE[shift.type] || SHIFT_BADGE.Standard;
  return (
    <div style={{ position:"fixed",inset:0,background:"rgba(5,6,10,0.85)",backdropFilter:"blur(8px)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center",padding:20 }} onClick={onClose}>
      <div style={{ background:T.bgCard,border:`1px solid ${T.borderHi}`,borderRadius:16,padding:"32px",maxWidth:460,width:"100%",boxShadow:"0 32px 80px rgba(0,0,0,0.6)",animation:"fadeUp 0.25s ease" }} onClick={e=>e.stopPropagation()}>
        <div style={{ display:"flex",alignItems:"center",gap:10,marginBottom:8 }}>
          <span style={{ width:10,height:10,borderRadius:"50%",background:badge.dot,display:"block",boxShadow:`0 0 8px ${badge.dot}` }}/>
          <span style={{ fontSize:11,fontWeight:700,color:badge.color,textTransform:"uppercase",letterSpacing:1 }}>{shift.type} Shift</span>
        </div>
        <div style={{ fontFamily:"'Playfair Display',serif",fontSize:22,color:T.white,marginBottom:6 }}>Confirm Application</div>
        <div style={{ fontSize:14,color:T.dim,marginBottom:22,lineHeight:1.6 }}>Applying to <span style={{color:T.white}}>{shift.pharmacy_name}</span>. The owner is notified the moment you submit.</div>
        <div style={{ background:T.bg,borderRadius:10,padding:16,marginBottom:20,border:`1px solid ${T.border}` }}>
          {[["Date",shift.shift_date],["Hours",`${fmt12(shift.start_time)}–${fmt12(shift.end_time)}`],["Rate",`$${shift.rate}/hr`],["Software",shift.software],["Location",shift.location]].map(([l,v])=>(
            <div key={l} style={{ display:"flex",justifyContent:"space-between",fontSize:13,marginBottom:8,color:T.dim }}><span>{l}</span><span style={{color:T.white,fontWeight:500}}>{v}</span></div>
          ))}
        </div>
        <div style={{ fontSize:12,fontWeight:700,color:T.dim,marginBottom:7,letterSpacing:0.5,textTransform:"uppercase" }}>Message (optional)</div>
        <textarea value={msg} onChange={e=>setMsg(e.target.value)} placeholder="Introduce yourself or mention relevant experience…"
          style={{ width:"100%",background:T.bg,border:`1px solid ${T.border}`,borderRadius:8,padding:"10px 12px",fontSize:13,color:T.white,fontFamily:"'Outfit',sans-serif",minHeight:68,resize:"vertical",outline:"none",boxSizing:"border-box",marginBottom:20,lineHeight:1.5 }}/>
        <div style={{ display:"flex",gap:10 }}>
          <button onClick={onClose} style={{ flex:1,padding:"11px 0",borderRadius:8,border:`1px solid ${T.border}`,background:"transparent",color:T.dim,fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>Cancel</button>
          <button onClick={()=>onConfirm(msg)} style={{ flex:2,padding:"11px 0",borderRadius:8,border:"none",background:T.amber,color:"#000",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>Confirm Application →</button>
        </div>
      </div>
    </div>
  );
}

// ── POST SHIFT ────────────────────────────────────────────────────────────────
// Listing fees are charged per day at a flat daily rate for the shift type.
// There are no bundles, tiers, or volume discounts.
function PostView() {
  const { user, setShowAuth } = useApp() || {};
  const navigate = useNavigate();

  const [form, setForm] = useState({
    pharmacy_name:"", location:"", region:"Metro",
    date_from:"", date_to:"",
    start_time:"09:00", end_time:"17:00", rate:"",
    type:"Standard", software:"Fred Dispense",
    travel_paid:false, accommodation:false, notes:"",
    termsAccepted:false,
  });
  const [step, setStep] = useState("form");
  const [error, setError] = useState("");
  const [typeAutoSet, setTypeAutoSet] = useState(false);
  const [freeEligible, setFreeEligible] = useState(false);
  const [posting, setPosting] = useState(false);

  // Free first shift eligibility: signed in + has never posted a shift.
  useEffect(() => {
    const checkFreeEligibility = async () => {
      try {
        const t = localStorage.getItem("ss_token");
        const u = JSON.parse(localStorage.getItem("ss_user") || "null");
        if (!t || !u?.id) { setFreeEligible(false); return; }
        const res = await fetch(
          `${SUPA_URL}/rest/v1/shifts?owner_id=eq.${u.id}&select=id&limit=1`,
          { headers: { "apikey": SUPA_KEY, "Authorization": `Bearer ${t}` } }
        );
        const data = await res.json();
        setFreeEligible(Array.isArray(data) && data.length === 0);
      } catch(e) { console.warn("Free shift eligibility check failed:", e); }
    };
    checkFreeEligibility();
  }, [user?.id]);

  const set   = k => e => setForm(p=>({...p,[k]:e.target.value}));
  const check = k => e => setForm(p=>({...p,[k]:e.target.checked}));

  const handleDateFrom = e => {
    const val = e.target.value;
    const detected = detectShiftType(val);
    setForm(p => ({ ...p, date_from: val, type: detected || "Standard" }));
    setTypeAutoSet(!!detected);
  };

  const days      = getDayCount(form.date_from, form.date_to);
  const dailyRate = DAILY_RATE[form.type] || DAILY_RATE.Standard;
  const total     = getListingTotal(days, form.type);

  const handleContinue = () => {
    if (!form.pharmacy_name||!form.location||!form.date_from||!form.rate) {
      setError("Please fill in all required fields — Pharmacy Name, Location, Start Date and Rate."); return;
    }
    if (form.date_to && new Date(form.date_to) < new Date(form.date_from)) {
      setError("End date cannot be before start date."); return;
    }
    setError(""); setStep("pay");
  };

  const handlePay = async () => {
    // Never start a checkout or a posting from inside the iOS app (guideline 3.1.1).
    if (IS_IOS_APP) return;
    const sessionUser = JSON.parse(localStorage.getItem("ss_user") || "null");
    const t = localStorage.getItem("ss_token");

    if (!t || !sessionUser?.id) {
      setError("Please sign in to post a shift.");
      if (setShowAuth) setShowAuth(true);
      return;
    }

    const shiftPayload = {
      owner_id: sessionUser.id,
      posted_by: sessionUser.id,
      pharmacy_name: form.pharmacy_name,
      location: form.location,
      region: form.region,
      shift_date: form.date_from,
      date_to: form.date_to || form.date_from,
      start_time: form.start_time,
      end_time: form.end_time,
      rate: form.rate,
      type: form.type,
      software: form.software,
      travel_paid: form.travel_paid,
      accommodation: form.accommodation,
      notes: form.notes,
      status: "active",
      payment_status: freeEligible ? "free" : "paid",
    };

    // ── FREE FIRST SHIFT: post directly to Supabase, no Stripe ──────────────
    if (freeEligible) {
      if (posting) return;
      setPosting(true);
      try {
        const res = await fetch(`${SUPA_URL}/rest/v1/shifts`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": SUPA_KEY,
            "Authorization": `Bearer ${t}`,
            "Prefer": "return=representation",
          },
          body: JSON.stringify(shiftPayload),
        });
        if (res.ok) {
          try {
            const inserted = await res.json();
            const newShift = Array.isArray(inserted) ? inserted[0] : inserted;
            if (newShift?.id) {
              fetch("/api/notify-shift", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ shiftId: newShift.id }),
              }).catch(e => console.warn("notify-shift failed:", e));
            }
          } catch (e) {
            console.warn("Could not read inserted shift:", e);
          }
          setFreeEligible(false);
          setStep("success");
        } else {
          const err = await res.text();
          console.warn("Free shift insert failed:", err);
          setError("Couldn't post your free shift — please try again or contact hello@scriptshiftwa.com.au.");
        }
      } catch(e) {
        console.warn("Free shift post error:", e);
        setError("Network error — please check your connection and try again.");
      }
      setPosting(false);
      return;
    }

    // ── PAID FLOW: server-side Checkout Session, priced days × daily rate ────
    if (posting) return;
    setPosting(true);
    setError("");
    try {
      const res = await fetch("/api/create-checkout-session", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${t}`,
        },
        body: JSON.stringify({ shift: shiftPayload, origin: window.location.origin }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setError(data.error || "Couldn't start checkout — please try again.");
        setPosting(false);
        return;
      }
      window.location.href = data.url;
    } catch(e) {
      console.warn("Checkout session error:", e);
      setError("Network error — please check your connection and try again.");
      setPosting(false);
    }
  };

  const inputStyle = { width:"100%",background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:8,padding:"10px 14px",fontSize:14,color:T.white,fontFamily:"'Outfit',sans-serif",outline:"none",boxSizing:"border-box",marginBottom:18 };
  const labelStyle = { fontSize:11,fontWeight:700,color:T.dimmer,letterSpacing:0.8,textTransform:"uppercase",display:"block",marginBottom:6 };

  return (
    <div style={{ maxWidth:600,animation:"fadeUp 0.3s ease" }}>
      <div style={{ fontFamily:"'Playfair Display',serif",fontSize:28,color:T.white,marginBottom:6 }}>Post a Shift</div>
      <div style={{ fontSize:14,color:T.dim,marginBottom:20,lineHeight:1.6 }}>
        Advertise a single shift or a multi-day block. The listing fee is charged per day at a flat daily rate — no bundles, no commission, no subscription.
      </div>

      {/* Daily rate card — rates vary by shift type only, never by quantity */}
      <div style={{ display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8,marginBottom:12 }}>
        {SHIFT_TYPES.map(t=>(
          <div key={t} style={{ background:form.type===t?"rgba(240,165,0,0.06)":T.bgCard,border:`1px solid ${form.type===t?T.amber:T.border}`,borderRadius:10,padding:"10px 8px",textAlign:"center",transition:"all 0.15s" }}>
            <div style={{ fontSize:13,fontWeight:700,color:T.white,marginBottom:2 }}>{t}</div>
            <div style={{ fontSize:11,color:T.amber,fontWeight:600 }}>${DAILY_RATE[t]} / day</div>
          </div>
        ))}
      </div>

      {freeEligible && step !== "success" && (
        <div style={{ background:"rgba(0,229,176,0.06)",border:`1px solid ${T.mint}`,borderRadius:12,padding:"14px 20px",marginBottom:20,display:"flex",alignItems:"center",gap:12,animation:"fadeUp 0.3s ease" }}>
          <span style={{ fontSize:22 }}>🎁</span>
          <div>
            <div style={{ fontSize:14,fontWeight:700,color:T.mintText,marginBottom:2 }}>Your first shift is free</div>
            <div style={{ fontSize:13,color:T.dim,lineHeight:1.5 }}>Welcome to ScriptShift WA — your first shift posting is on us. Any type, any region, no payment required.</div>
          </div>
        </div>
      )}

      {!user && (
        <div style={{ background:"rgba(0,229,176,0.06)",border:`1px dashed ${T.mint}`,borderRadius:12,padding:"12px 20px",marginBottom:20,fontSize:13,color:T.dim }}>
          🎁 <span style={{color:T.mintText,fontWeight:700}}>New to ScriptShift?</span> Your first shift posting is free — sign in or register when you post to claim it.
        </div>
      )}

      {step==="form" && (
        <div style={{ background:T.bgCard,borderRadius:14,padding:28,border:`1px solid ${T.border}` }}>
          {error && <div style={{ background:T.coralDim,border:`1px solid ${T.coral}`,borderRadius:8,padding:"10px 14px",fontSize:13,color:T.coral,marginBottom:18 }}>⚠ {error}</div>}

          <label style={labelStyle}>Pharmacy Name *</label>
          <input style={inputStyle} placeholder="e.g. Karratha Day & Night Pharmacy" value={form.pharmacy_name} onChange={set("pharmacy_name")} />

          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:14 }}>
            <div><label style={labelStyle}>Location *</label><input style={inputStyle} placeholder="Suburb, City WA" value={form.location} onChange={set("location")} /></div>
            <div><label style={labelStyle}>Region</label><select style={inputStyle} value={form.region} onChange={set("region")}><option>Metro</option><option>Regional</option></select></div>
          </div>

          <div style={{ background:T.bg,borderRadius:10,padding:16,marginBottom:18,border:`1px solid ${T.border}` }}>
            <div style={{ fontSize:12,fontWeight:700,color:T.amber,marginBottom:12,letterSpacing:0.5 }}>📅 SHIFT DATE RANGE</div>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:14 }}>
              <div>
                <label style={labelStyle}>Start Date *</label>
                <input type="date" style={{...inputStyle,marginBottom:0}} value={form.date_from} onChange={handleDateFrom} />
              </div>
              <div>
                <label style={labelStyle}>End Date <span style={{color:T.dimmer,fontWeight:400,textTransform:"none",letterSpacing:0}}>(optional)</span></label>
                <input type="date" style={{...inputStyle,marginBottom:0}} value={form.date_to} onChange={set("date_to")} min={form.date_from} />
              </div>
            </div>
            {days > 0 && (
              <div style={{ marginTop:12,padding:"8px 12px",background:"rgba(240,165,0,0.06)",borderRadius:8,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                <span style={{ fontSize:13,color:T.dim }}>
                  {days} listing day{days>1?"s":""} × ${dailyRate}
                </span>
                {freeEligible
                  ? <span style={{ fontSize:15,fontWeight:700,color:T.mintText }}><s style={{color:T.dimmer,fontWeight:400,marginRight:6}}>{fmtAud(total)}</s>FREE</span>
                  : <span style={{ fontSize:15,fontWeight:700,color:T.amber }}>{fmtAud(total)}</span>}
              </div>
            )}
          </div>

          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:14 }}>
            <div><label style={labelStyle}>Shift Type {typeAutoSet && <span style={{color:T.amber,fontWeight:600,fontSize:10,letterSpacing:0,textTransform:"none",marginLeft:6}}>⚡ Auto-detected</span>}</label><select style={inputStyle} value={form.type} onChange={e=>{set("type")(e);setTypeAutoSet(false);}}>{SHIFT_TYPES.map(t=><option key={t}>{t}</option>)}</select></div>
            <div><label style={labelStyle}>Rate ($/hr) *</label><input type="number" style={inputStyle} placeholder="85" value={form.rate} onChange={set("rate")} /></div>
          </div>

          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:14 }}>
            <div><label style={labelStyle}>Start Time</label><input type="time" style={inputStyle} value={form.start_time} onChange={set("start_time")} /></div>
            <div><label style={labelStyle}>End Time</label><input type="time" style={inputStyle} value={form.end_time} onChange={set("end_time")} /></div>
          </div>

          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:14 }}>
            <div><label style={labelStyle}>Software</label><select style={inputStyle} value={form.software} onChange={set("software")}>{["Fred Dispense","Minfos","LOTS","Corum Health","Other"].map(s=><option key={s}>{s}</option>)}</select></div>
            <div><label style={labelStyle}>Perks</label><div style={{ display:"flex",gap:16,paddingTop:6 }}>{[["travel_paid","✈ Travel"],["accommodation","🏨 Stay"]].map(([k,l])=><label key={k} style={{ display:"flex",alignItems:"center",gap:7,fontSize:13,color:T.dim,cursor:"pointer" }}><input type="checkbox" checked={form[k]} onChange={check(k)} style={{accentColor:T.mint}} /> {l}</label>)}</div></div>
          </div>

          <label style={labelStyle}>Notes</label>
          <textarea style={{...inputStyle,minHeight:72,resize:"vertical"}} placeholder="Script volume, services, parking…" value={form.notes} onChange={set("notes")} />

          <button onClick={handleContinue} style={{ background:freeEligible?T.mint:T.amber,color:"#000",border:"none",borderRadius:9,padding:"13px 32px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
            {freeEligible ? "Continue — First Shift Free →" : `Continue to Payment (${days>0?fmtAud(total):`$${dailyRate}/day`}) →`}
          </button>
        </div>
      )}

      {step==="pay" && (
        <div style={{ background:T.bgCard,borderRadius:14,padding:28,border:`1px solid ${T.border}`,animation:"fadeUp 0.3s ease" }}>
          <div style={{ fontFamily:"'Playfair Display',serif",fontSize:22,color:T.white,marginBottom:6 }}>Almost live!</div>
          <div style={{ fontSize:14,color:T.dim,marginBottom:12,lineHeight:1.6 }}>
            {freeEligible
              ? "Review your shift details below. Your first shift is free — it goes live the moment you confirm."
              : <>Click below to pay securely via Stripe. Your shift{days>1?"s go":" goes"} live the moment payment is confirmed.</>}
          </div>
          <div style={{ background:T.bg,borderRadius:10,padding:18,marginBottom:20,border:`1px solid ${T.border}` }}>
            {[
              ["Pharmacy", form.pharmacy_name],
              ["Location", form.location],
              ["Dates", days>1?`${form.date_from} → ${form.date_to} (${days} days)`:form.date_from],
              ["Hours", `${fmt12(form.start_time)} – ${fmt12(form.end_time)}`],
              ["Rate", `$${form.rate}/hr`],
              ["Type", form.type],
              ["Software", form.software],
            ].map(([l,v])=>(
              <div key={l} style={{ display:"flex",justifyContent:"space-between",fontSize:13,marginBottom:8,color:T.dim }}><span>{l}</span><span style={{color:T.white,fontWeight:500}}>{v}</span></div>
            ))}
          </div>
          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",background:freeEligible?"rgba(0,229,176,0.06)":"rgba(240,165,0,0.06)",border:`1px solid ${freeEligible?"rgba(0,229,176,0.25)":"rgba(240,165,0,0.2)"}`,borderRadius:10,padding:"16px 20px",marginBottom:12 }}>
            <div>
              <div style={{ fontSize:13,color:T.dim,marginBottom:3 }}>
                {freeEligible
                  ? "First shift posting — welcome offer"
                  : `${form.type} shift listing — ${days} day${days!==1?"s":""} × $${dailyRate}`}
              </div>
              <div style={{ fontSize:12,color:T.dimmer }}>Per-day listing fee · No commission · No subscription</div>
            </div>
            <div style={{ fontFamily:"'Playfair Display',serif",fontSize:28,color:freeEligible?T.mintText:T.white }}>
              {freeEligible ? <><s style={{fontSize:16,color:T.dimmer,marginRight:8}}>{fmtAud(total)}</s>FREE</> : fmtAud(total)}
            </div>
          </div>
          <div style={{ fontSize:12,color:T.dimmer,marginBottom:10 }}>
            {freeEligible ? "🎁 No payment required for your first shift" : "🔒 Redirects to Stripe secure checkout · Australian GST applies"}
          </div>
          <div style={{ background:"rgba(255,255,255,0.03)",border:`1px solid ${T.border}`,borderRadius:10,padding:"14px 16px",marginBottom:20 }}>
            <label style={{ display:"flex",alignItems:"flex-start",gap:10,cursor:"pointer" }}>
              <input
                type="checkbox"
                checked={form.termsAccepted||false}
                onChange={e=>setForm(p=>({...p,termsAccepted:e.target.checked}))}
                style={{ marginTop:3,accentColor:T.amber,width:16,height:16,flexShrink:0 }}
              />
              <span style={{ fontSize:12,color:T.dim,lineHeight:1.6 }}>
                I have read and agree to the{" "}
                <a href="/terms-of-service.html" target="_blank" rel="noreferrer" style={{ color:T.amber,textDecoration:"underline" }}>Terms of Service</a>
                {" "}and{" "}
                <a href="/refund-policy.html" target="_blank" rel="noreferrer" style={{ color:T.amber,textDecoration:"underline" }}>Refund Policy</a>.
                {" "}I understand that shift listing fees are non-refundable once payment is processed, and that it is my responsibility to verify pharmacist AHPRA registration before engagement.
              </span>
            </label>
          </div>
          <div style={{ display:"flex",gap:10 }}>
            <button onClick={()=>setStep("form")} style={{ flex:1,padding:"12px 0",borderRadius:8,border:`1px solid ${T.border}`,background:"transparent",color:T.dim,fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>← Back</button>
            <button
              onClick={()=>{ if(!form.termsAccepted){setError("Please read and accept the Terms of Service and Refund Policy to continue.");return;} setError(""); handlePay(); }}
              disabled={posting}
              style={{ flex:2,padding:"12px 0",borderRadius:8,border:"none",background:form.termsAccepted?(freeEligible?T.mint:T.stripe):"#333",color:form.termsAccepted?(freeEligible?"#000":"#fff"):"#666",fontSize:14,fontWeight:700,cursor:form.termsAccepted&&!posting?"pointer":"not-allowed",fontFamily:"'Outfit',sans-serif",transition:"all 0.2s" }}
            >{posting ? "Processing…" : freeEligible ? "🎁 Post Free Shift →" : `Pay ${fmtAud(total)} via Stripe →`}</button>
          </div>
          {error && <div style={{ marginTop:12,fontSize:13,color:T.coral }}>{error}</div>}
        </div>
      )}

      {step==="success" && (
        <div style={{ background:T.bgCard,borderRadius:14,padding:"40px 28px",border:`1px solid ${T.mint}`,textAlign:"center",animation:"fadeUp 0.3s ease" }}>
          <div style={{ fontSize:44,marginBottom:14 }}>🎉</div>
          <div style={{ fontFamily:"'Playfair Display',serif",fontSize:24,color:T.white,marginBottom:8 }}>Your shift is live!</div>
          <div style={{ fontSize:14,color:T.dim,marginBottom:28,lineHeight:1.7,maxWidth:380,margin:"0 auto 28px" }}>
            Your free first shift has been posted to the live board. AHPRA-registered pharmacists across WA can now see and apply for it — you'll find their applications in the Applications tab.
          </div>
          <div style={{ display:"flex",gap:10,justifyContent:"center",flexWrap:"wrap" }}>
            <button onClick={()=>navigate("/browse")}
              style={{ background:"transparent",border:`1px solid ${T.border}`,color:T.dim,borderRadius:9,padding:"12px 24px",fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
              View Live Board
            </button>
            <button onClick={()=>navigate("/applications")}
              style={{ background:T.amber,color:"#000",border:"none",borderRadius:9,padding:"12px 28px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
              View Applications →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function DeleteAccountSection({ token, onDeleted }) {
  const [step, setStep] = useState("idle");
  const [error, setError] = useState(null);

  const handleConfirm = async () => {
    setStep("deleting");
    setError(null);
    try {
      const t = localStorage.getItem("ss_token");
      if (!t) throw new Error("Not signed in.");
      const res = await fetch("/api/delete-account", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${t}`,
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete account.");
      try {
        localStorage.removeItem("ss_token");
        localStorage.removeItem("ss_user");
        localStorage.removeItem("ss_refresh_token");
        localStorage.removeItem("ss_applied");
      } catch(e) {}
      setStep("done");
      setTimeout(() => onDeleted(), 2000);
    } catch(err) {
      setError(err.message);
      setStep("confirm");
    }
  };

  if (step === "done") return (
    <div style={{ background:"rgba(0,229,176,0.06)",border:`1px solid ${T.mint}`,borderRadius:8,padding:"12px 16px",marginBottom:10,fontSize:13,color:T.mintText,fontWeight:600 }}>
      ✓ Account deleted. Redirecting…
    </div>
  );

  return (
    <div style={{ marginBottom:10 }}>
      {step === "idle" && (
        <button onClick={() => setStep("confirm")}
          style={{ width:"100%",padding:"10px 0",borderRadius:8,border:`1px solid #3a1a1a`,background:"transparent",color:"#e05555",fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
          Delete Account
        </button>
      )}
      {step === "confirm" && (
        <div style={{ background:"#1a0e0e",border:`1px solid #e05555`,borderRadius:8,padding:"14px 16px" }}>
          <div style={{ fontSize:13,color:T.white,marginBottom:12,lineHeight:1.6 }}>
            Permanently delete your account and all data?{" "}
            <strong style={{ color:"#e05555" }}>This cannot be undone.</strong>
          </div>
          {error && <div style={{ fontSize:12,color:"#e05555",marginBottom:10 }}>⚠ {error}</div>}
          <div style={{ display:"flex",gap:8 }}>
            <button onClick={() => { setStep("idle"); setError(null); }}
              style={{ flex:1,padding:"9px 0",borderRadius:7,border:`1px solid ${T.border}`,background:"transparent",color:T.dim,fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
              Cancel
            </button>
            <button onClick={handleConfirm}
              style={{ flex:1,padding:"9px 0",borderRadius:7,border:"none",background:"#e05555",color:"#fff",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
              Yes, Delete
            </button>
          </div>
        </div>
      )}
      {step === "deleting" && (
        <div style={{ fontSize:13,color:T.dim,padding:"10px 0",textAlign:"center" }}>⏳ Deleting account…</div>
      )}
    </div>
  );
}

// ── MARKETING PREFERENCE (news & tips opt-in) ────────────────────────────────
function MarketingPreference({ user, token }) {
  const [optIn, setOptIn]     = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [msg, setMsg]         = useState("");

  useEffect(()=>{
    if (!user?.id) return;
    const t = token || localStorage.getItem("ss_token");
    fetch(`${SUPA_URL}/rest/v1/profiles?id=eq.${user.id}&select=marketing_opt_in`, {
      headers: { "apikey": SUPA_KEY, "Authorization": `Bearer ${t}` }
    })
      .then(r => r.json())
      .then(d => { if (Array.isArray(d) && d[0]) setOptIn(!!d[0].marketing_opt_in); })
      .catch(()=>{})
      .finally(()=>setLoading(false));
  }, [user?.id, token]);

  const handleChange = async (e) => {
    const next = e.target.checked;
    setSaving(true); setMsg("");
    try {
      const t = token || localStorage.getItem("ss_token");
      const res = await fetch(`${SUPA_URL}/rest/v1/profiles?id=eq.${user.id}`, {
        method: "PATCH",
        headers: { ...supaHeaders(t), "Prefer": "return=minimal" },
        body: JSON.stringify({ marketing_opt_in: next, marketing_opt_in_at: next ? new Date().toISOString() : null }),
      });
      if (!res.ok) throw new Error(await res.text());
      setOptIn(next);
      setMsg(next ? "You're subscribed to news and tips." : "You're unsubscribed from news and tips.");
    } catch(err) {
      console.warn("Marketing preference save failed:", err);
      setMsg("Couldn't save. Please try again.");
    }
    setSaving(false);
  };

  if (loading) return null;
  return (
    <div style={{ background:T.bg,borderRadius:10,padding:"14px 16px",border:`1px solid ${T.border}`,marginBottom:12 }}>
      <label style={{ display:"flex",alignItems:"center",gap:10,cursor:"pointer",fontSize:13,color:T.white }}>
        <input type="checkbox" checked={optIn} disabled={saving} onChange={handleChange}
          style={{ accentColor:T.amber,width:16,height:16 }} />
        Send me ScriptShift news and tips
      </label>
      {msg && <div style={{ fontSize:12,color:T.dim,marginTop:6,marginLeft:26 }}>{msg}</div>}
    </div>
  );
}

// ── PROFILE VIEW ──────────────────────────────────────────────────────────────
function ProfileView({ user, token, onSignOut }) {
  const meta = user?.user_metadata || {};
  const [editing, setEditing] = useState(false);
  const [saving, setSaving]   = useState(false);
  const [saved, setSaved]     = useState(false);
  const [form, setForm] = useState({
    full_name: meta.full_name||"",
    phone: meta.phone||"",
    min_rate: meta.min_rate||"60",
    open_to_travel: meta.open_to_travel||false,
    software: meta.software||"",
    ahpra_number: meta.ahpra_number||"",
    regions: meta.regions||"",
  });
  const set = k => e => setForm(p=>({...p,[k]:e.target.value}));

  const handleSave = async () => {
    setSaving(true);
    try {
      await fetch(SUPA_URL + "/auth/v1/user", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPA_KEY,
          "Authorization": "Bearer " + (token || SUPA_KEY),
        },
        body: JSON.stringify({ data: form })
      });
      await fetch(SUPA_URL + "/rest/v1/profiles?id=eq." + user.id, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPA_KEY,
          "Authorization": "Bearer " + (token || SUPA_KEY),
          "Prefer": "return=minimal",
        },
        body: JSON.stringify({
          full_name: form.full_name,
          phone: form.phone,
          ahpra_number: form.ahpra_number,
          software: form.software,
          regions: form.regions,
          min_rate: form.min_rate,
          open_to_travel: form.open_to_travel,
        }),
      });
      setSaved(true);
      setEditing(false);
      setTimeout(()=>setSaved(false), 3000);
    } catch(e) { console.warn("Save error:", e); }
    setSaving(false);
  };

  const inputSt = { width:"100%",background:T.bg,border:`1px solid ${T.border}`,borderRadius:8,padding:"9px 14px",fontSize:14,color:T.white,fontFamily:"'Outfit',sans-serif",outline:"none",boxSizing:"border-box",marginBottom:10 };
  const lblSt = { fontSize:11,fontWeight:700,color:T.dimmer,letterSpacing:0.8,textTransform:"uppercase",display:"block",marginBottom:6 };
  const SOFTWARE_OPTIONS = ["Fred Dispense","Minfos","LOTS","Corum Health","Other"];

  return (
    <div style={{ animation:"fadeUp 0.3s ease",maxWidth:560 }}>
      {saved && (
        <div style={{ background:T.mintDim,border:`1px solid ${T.mint}`,borderRadius:10,padding:"10px 16px",marginBottom:10,fontSize:13,color:T.mintText,fontWeight:600 }}>
          ✓ Profile updated successfully!
        </div>
      )}
      <div style={{ background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:16,padding:28 }}>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:20 }}>
          <div style={{ display:"flex",alignItems:"center",gap:16 }}>
            <div style={{ width:64,height:64,borderRadius:"50%",background:`linear-gradient(135deg,${T.amber},#C05621)`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:24 }}>💊</div>
            <div>
              <div style={{ fontFamily:"'Playfair Display',serif",fontSize:20,color:T.white,marginBottom:2 }}>{form.full_name || meta.full_name || "Pharmacist"}</div>
              <div style={{ fontSize:12,color:T.dim }}>{user?.email}</div>
              <div style={{ fontSize:11,color:T.mint,marginTop:4,fontWeight:600 }}>✓ AHPRA: {form.ahpra_number || meta.ahpra_number || "Pending"}</div>
            </div>
          </div>
          <button onClick={()=>setEditing(!editing)} style={{ background:editing?T.amberDim:"transparent",border:`1px solid ${editing?T.amber:T.border}`,color:editing?T.amberText:T.dim,borderRadius:8,padding:"6px 16px",fontSize:12,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
            {editing ? "Cancel" : "✏ Edit Profile"}
          </button>
        </div>

        {!editing ? (
          <>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr 1fr",padding:"16px 0",borderTop:`1px solid ${T.border}`,borderBottom:`1px solid ${T.border}`,marginBottom:20,gap:8 }}>
              {[
                ["Software", form.software||meta.software||"—"],
                ["Phone", form.phone||meta.phone||"—"],
                ["Min Rate", "$" + (form.min_rate||meta.min_rate||"60") + "/hr"],
              ].map(([l,v])=>(
                <div key={l} style={{ textAlign:"center" }}>
                  <div style={{ fontSize:13,color:T.white,fontWeight:600,marginBottom:2 }}>{v}</div>
                  <div style={{ fontSize:10,color:T.dimmer,textTransform:"uppercase",letterSpacing:0.5 }}>{l}</div>
                </div>
              ))}
            </div>
            <div style={{ background:T.bg,borderRadius:10,padding:"14px 16px",border:`1px solid ${T.border}`,marginBottom:12 }}>
              <div style={{ fontSize:11,fontWeight:700,color:T.dimmer,letterSpacing:0.8,textTransform:"uppercase",marginBottom:8 }}>Registration</div>
              <div style={{ fontSize:13,color:T.white }}>AHPRA: <span style={{color:T.mint,fontWeight:600}}>{form.ahpra_number||meta.ahpra_number||"Not set"}</span></div>
              {(form.regions||meta.regions) && <div style={{ fontSize:13,color:T.dim,marginTop:4 }}>Regions: {form.regions||meta.regions}</div>}
              <div style={{ fontSize:13,color:T.dim,marginTop:4 }}>Open to travel: {form.open_to_travel?"Yes":"No"}</div>
            </div>
            <div style={{ background:T.bg,borderRadius:10,padding:"14px 16px",border:`1px solid ${T.border}`,marginBottom:20 }}>
              <div style={{ fontSize:12,fontWeight:700,color:T.amber,marginBottom:4,letterSpacing:0.5 }}>🔔 REAL-TIME ALERTS ACTIVE</div>
              <div style={{ fontSize:13,color:T.dim,lineHeight:1.6 }}>You'll be notified when new shifts match your location and software preferences.</div>
            </div>
            <CalendarSubscribe user={user} />
            <MarketingPreference user={user} token={token} />
            <DeleteAccountSection token={token} onDeleted={onSignOut} />
            <button onClick={onSignOut} style={{ width:"100%",padding:"10px 0",borderRadius:8,border:`1px solid ${T.border}`,background:"transparent",color:T.dim,fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
              Sign Out
            </button>
          </>
        ) : (
          <>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:14 }}>
              <div><label style={lblSt}>Full Name</label><input style={inputSt} value={form.full_name} onChange={set("full_name")} placeholder="Your full name" /></div>
              <div><label style={lblSt}>Phone</label><input style={inputSt} type="tel" value={form.phone} onChange={set("phone")} placeholder="04xx xxx xxx" /></div>
              <div><label style={lblSt}>AHPRA Number</label><input style={inputSt} value={form.ahpra_number} onChange={set("ahpra_number")} placeholder="PHA0001234567" /></div>
              <div><label style={lblSt}>Min Rate ($/hr)</label><input style={inputSt} type="number" value={form.min_rate} onChange={set("min_rate")} placeholder="60" /></div>
            </div>
            <div style={{marginBottom:10}}>
              <label style={lblSt}>Dispensing Software (select all you know)</label>
              <div style={{ display:"flex",flexWrap:"wrap",gap:8,marginTop:6 }}>
                {SOFTWARE_OPTIONS.map(sw => {
                  const selected = (typeof form.software === "string" ? form.software.split(",").map(s=>s.trim()) : []).includes(sw);
                  return (
                    <div key={sw} onClick={()=>{
                      const current = typeof form.software === "string" ? form.software.split(",").map(s=>s.trim()).filter(Boolean) : [];
                      const updated = current.includes(sw) ? current.filter(s=>s!==sw) : [...current, sw];
                      setForm(p=>({...p, software: updated.join(", ")}));
                    }} style={{
                      padding:"6px 14px",borderRadius:20,fontSize:13,fontWeight:600,cursor:"pointer",
                      background: selected ? T.amber : "transparent",
                      color: selected ? "#000" : T.dim,
                      border: `1.5px solid ${selected ? T.amber : T.border}`,
                      transition:"all 0.15s"
                    }}>{sw}</div>
                  );
                })}
              </div>
            </div>
            <div style={{marginBottom:10}}>
              <label style={lblSt}>Preferred Regions</label>
              <input style={inputSt} value={form.regions} onChange={set("regions")} placeholder="e.g. Perth Metro, Pilbara" />
            </div>
            <label style={{ display:"flex",alignItems:"center",gap:10,cursor:"pointer",marginBottom:20,fontSize:13,color:T.white }}>
              <input type="checkbox" checked={form.open_to_travel} onChange={e=>setForm(p=>({...p,open_to_travel:e.target.checked}))} style={{accentColor:T.mint,width:16,height:16}} />
              Open to regional travel and accommodation
            </label>
            <div style={{ display:"flex",gap:10 }}>
              <button onClick={()=>setEditing(false)} style={{ flex:1,padding:"11px 0",borderRadius:8,border:`1px solid ${T.border}`,background:"transparent",color:T.dim,fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>Cancel</button>
              <button onClick={handleSave} disabled={saving} style={{ flex:2,padding:"11px 0",borderRadius:8,border:"none",background:T.mint,color:"#000",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
                {saving ? "Saving…" : "✓ Save Changes"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── LEGAL MODAL ───────────────────────────────────────────────────────────────
const LEGAL_CONTENT = {
  terms: {
    title: "Terms of Service",
    updated: "Effective 17 July 2026 — ScriptShift Technologies Pty Ltd (ABN 21 698 500 542)",
    sections: [
      { h: "1. About ScriptShift WA", p: "ScriptShift WA is an online marketplace operated by ScriptShift Technologies Pty Ltd (ABN 21 698 500 542) that connects pharmacy owners with locum pharmacists in Western Australia. Shifts advertised on the platform are worked in person at a physical pharmacy premises in Western Australia. By using our platform at scriptshiftwa.com.au, you agree to these Terms of Service." },
      { h: "2. Who Can Use ScriptShift WA", p: "Pharmacy owners must be the owner, manager or authorised representative of a pharmacy operating in Western Australia and hold all necessary licences under the Pharmacy Act 2010 (WA). Pharmacists must be currently registered with AHPRA with an active, unconditional registration. You are responsible for maintaining the confidentiality of your account credentials." },
      { h: "3. Shift Listing Fees", p: "Pharmacists use ScriptShift WA free of charge. Pharmacy owners pay a listing fee to advertise a shift. The fee is charged per calendar day the shift is advertised for, at a flat daily rate determined by shift type: Standard $9 AUD per day · Weekend $14 AUD per day · Emergency $19 AUD per day (all GST inclusive). The total is the daily rate multiplied by the number of listing days. There are no bundles, tiers, volume discounts, subscriptions or commissions. The fee purchases advertising of a real-world employment engagement; it does not unlock any feature or content on the platform. New pharmacy owners may be eligible for one complimentary first shift listing, offered at ScriptShift's discretion and subject to change or withdrawal at any time. Fees are non-refundable once a shift is published. We reserve the right to update fees with 7 days' notice." },
      { h: "4. AHPRA Verification", p: "Pharmacists must provide their valid AHPRA registration number during sign-up. By providing this number, you confirm your registration is current and unconditional. ScriptShift WA displays your AHPRA number to pharmacy owners for verification purposes. It is the pharmacy owner's responsibility to confirm registration status before engaging a pharmacist." },
      { h: "5. The Relationship Between Users", p: "ScriptShift WA is a marketplace platform only. We are not a party to any employment or contractor agreement between pharmacy owners and pharmacists. We are not responsible for the conduct of any user, accuracy of shift details, disputes arising from engagements, or payment of wages. Wages for shifts worked are agreed and paid directly between the pharmacy owner and the pharmacist, outside the platform. Users are solely responsible for ensuring compliance with all applicable laws including the Pharmacy Industry Award 2020." },
      { h: "6. Prohibited Conduct", p: "Users must not: provide false information including false AHPRA numbers; post shifts for pharmacies they are not authorised to represent; use the platform unlawfully; circumvent our payment system; or harass other users. Breach may result in immediate account suspension." },
      { h: "7. Limitation of Liability", p: "To the maximum extent permitted by Australian law, ScriptShift Technologies Pty Ltd is not liable for any indirect, incidental, special or consequential loss arising from your use of the platform. Our total liability is limited to the amount you paid us in the 3 months preceding any claim." },
      { h: "8. Governing Law", p: "These Terms are governed by the laws of Western Australia and the Commonwealth of Australia. Any disputes will be subject to the exclusive jurisdiction of the courts of Western Australia." },
      { h: "9. Contact", p: "hello@scriptshiftwa.com.au — ScriptShift Technologies Pty Ltd, Perth WA" },
    ]
  },
  privacy: {
    title: "Privacy Policy",
    updated: "Effective 17 July 2026 — ScriptShift Technologies Pty Ltd (ABN 21 698 500 542)",
    sections: [
      { h: "1. Our Commitment", p: "ScriptShift Technologies Pty Ltd is committed to protecting your personal information in accordance with the Australian Privacy Act 1988 (Cth) and the Australian Privacy Principles (APPs)." },
      { h: "2. Information We Collect", p: "Pharmacists: full name, email, phone, AHPRA registration number, dispensing software skills, preferred regions, minimum rate. Pharmacy owners: pharmacy name, location, shift details, payment info (processed by Stripe — we do not store card details). We may also collect browser type and IP address." },
      { h: "3. How We Use Your Information", p: "To create and manage your account; display your AHPRA number to pharmacy owners for verification; match pharmacists with shifts; process listing fee payments via Stripe; send shift match notifications; and comply with legal obligations." },
      { h: "4. Disclosure", p: "We share your information only with: pharmacy owners (name, AHPRA, skills, regions when you apply); Stripe (payment processing); and government authorities if required by law. We do not sell your personal information." },
      { h: "5. AHPRA Number", p: "Your AHPRA number is stored securely and displayed only to pharmacy owners on our platform for verification purposes. It is not publicly searchable." },
      { h: "6. Data Storage & Security", p: "Your data is stored securely using Supabase (servers in Sydney, Australia). We use HTTPS encryption and access controls. No internet transmission is completely secure." },
      { h: "7. Your Rights", p: "Under the Australian Privacy Act you have the right to access, correct, or request deletion of your personal information. Contact us at hello@scriptshiftwa.com.au. We respond within 30 days." },
      { h: "8. Complaints", p: "You may lodge a complaint with the Office of the Australian Information Commissioner (OAIC) at www.oaic.gov.au." },
      { h: "9. Contact", p: "Privacy Officer — hello@scriptshiftwa.com.au" },
    ]
  },
  refund: {
    title: "Refund Policy",
    updated: "Effective 17 July 2026 — ScriptShift Technologies Pty Ltd (ABN 21 698 500 542)",
    sections: [
      { h: "1. Listing Fees", p: "Shift listing fees are non-refundable once a shift is published and visible to pharmacists." },
      { h: "2. When We May Issue a Refund", p: "We will consider refunds for: (a) Technical errors where your shift was not published despite successful payment — we will publish the shift or refund in full; (b) Duplicate charges due to a system error — refunded within 5 business days; (c) Platform unavailability for more than 24 consecutive hours — we will offer a credit towards a future listing." },
      { h: "3. How to Request a Refund", p: "Email hello@scriptshiftwa.com.au within 7 days of payment with your registered email, payment date, pharmacy name, shift date and reason. We respond within 3 business days." },
      { h: "4. Cancellations & No-Shows", p: "If a pharmacy owner cancels after a pharmacist is engaged, the listing fee is not refundable. If a pharmacist no-shows, the listing fee is not refundable. These matters are between the pharmacy owner and pharmacist." },
      { h: "5. Consumer Guarantees", p: "Nothing in this policy excludes, restricts or modifies any consumer guarantee, right or remedy under the Australian Consumer Law." },
      { h: "6. Payment Processing", p: "Approved refunds are credited to your original payment method within 5–10 business days depending on your bank. All payments are processed by Stripe." },
      { h: "7. Contact", p: "hello@scriptshiftwa.com.au — ScriptShift Technologies Pty Ltd" },
    ]
  }
};

function LegalModal({ doc, onClose }) {
  const content = LEGAL_CONTENT[doc];
  if (!content) return null;
  return (
    <div style={{ position:"fixed",inset:0,background:"rgba(5,6,10,0.92)",backdropFilter:"blur(8px)",zIndex:350,display:"flex",alignItems:"center",justifyContent:"center",padding:20 }} onClick={onClose}>
      <div style={{ background:T.bgCard,border:`1px solid ${T.borderHi}`,borderRadius:20,maxWidth:640,width:"100%",maxHeight:"85vh",display:"flex",flexDirection:"column",boxShadow:"0 32px 80px rgba(0,0,0,0.7)",animation:"fadeUp 0.25s ease" }} onClick={e=>e.stopPropagation()}>
        <div style={{ padding:"24px 28px 16px",borderBottom:`1px solid ${T.border}`,display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexShrink:0 }}>
          <div>
            <div style={{ fontFamily:"'Playfair Display',serif",fontSize:22,color:T.white,marginBottom:4 }}>{content.title}</div>
            <div style={{ fontSize:11,color:T.dimmer,lineHeight:1.5 }}>{content.updated}</div>
          </div>
          <button onClick={onClose} style={{ background:"none",border:"none",color:T.dim,cursor:"pointer",fontSize:20,padding:"0 0 0 16px",flexShrink:0 }}>✕</button>
        </div>
        <div style={{ padding:"20px 28px",overflowY:"auto",flex:1 }}>
          {content.sections.map((s,i)=>(
            <div key={i} style={{ marginBottom:20 }}>
              <div style={{ fontSize:13,fontWeight:700,color:T.amber,marginBottom:6,letterSpacing:0.3 }}>{s.h}</div>
              <div style={{ fontSize:13,color:T.dim,lineHeight:1.7 }}>{s.p}</div>
            </div>
          ))}
          <div style={{ paddingTop:16,borderTop:`1px solid ${T.border}`,fontSize:11,color:T.dimmer,lineHeight:1.6 }}>
            For the full version of this document, contact hello@scriptshiftwa.com.au · ScriptShift Technologies Pty Ltd ABN 21 698 500 542
          </div>
        </div>
        <div style={{ padding:"16px 28px",borderTop:`1px solid ${T.border}`,flexShrink:0 }}>
          <button onClick={onClose} style={{ width:"100%",padding:"11px 0",borderRadius:9,border:"none",background:T.amber,color:"#000",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ── APPLICATIONS VIEW (Pharmacist) ───────────────────────────────────────────
function ApplicationsView({ user, token, shifts, applied, onBrowse }) {
  const [myApps, setMyApps] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(()=>{
    if (!user) { setLoading(false); return; }
    const load = async () => {
      try {
        const res = await fetch(
          SUPA_URL + "/rest/v1/applications?pharmacist_id=eq." + user.id + "&order=created_at.desc",
          { headers: { "apikey": SUPA_KEY, "Authorization": "Bearer " + SUPA_KEY } }
        );
        const data = await res.json();
        if (Array.isArray(data)) setMyApps(data);
      } catch(e) { console.warn(e); }
      setLoading(false);
    };
    load();
  }, [user, token]);

  const appsWithShifts = myApps.map(app => ({
    ...app,
    shift: shifts.find(s => s.id === app.shift_id && s.status === "active") || null
  })).filter(app => app.shift !== null);

  return (
    <div style={{ animation:"fadeUp 0.3s ease" }}>
      <div style={{ fontFamily:"'Playfair Display',serif",fontSize:28,color:T.white,marginBottom:6 }}>My Applications</div>
      <div style={{ fontSize:14,color:T.dim,marginBottom:28 }}>Track your shift applications in real time.</div>
      {loading ? (
        <div style={{ textAlign:"center",padding:"40px 0",color:T.dim }}>Loading...</div>
      ) : appsWithShifts.length === 0 ? (
        <div style={{ textAlign:"center",padding:"60px 20px",color:T.dim }}>
          <div style={{ fontSize:48,marginBottom:10,opacity:0.4 }}>◎</div>
          <div style={{ fontFamily:"'Playfair Display',serif",fontSize:22,color:T.white,marginBottom:8 }}>No applications yet</div>
          <div style={{ fontSize:14,color:T.dim,marginBottom:20 }}>Browse available shifts and apply to get started.</div>
          <button onClick={onBrowse} style={{ background:"transparent",border:`1.5px solid ${T.amber}`,color:T.amber,borderRadius:8,padding:"10px 28px",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>Browse Shifts →</button>
        </div>
      ) : (
        <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
          {appsWithShifts.filter(app => app.shift !== null && app.shift !== undefined).map((app,i) => (
            <div key={i} style={{ background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:12,padding:"18px 20px" }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:8,marginBottom:10 }}>
                <div>
                  <div style={{ fontWeight:700,fontSize:15,color:T.white,marginBottom:3 }}>
                    {app.shift ? app.shift.pharmacy_name : "Shift #" + app.shift_id.slice(0,8)}
                  </div>
                  {app.shift && (
                    <div style={{ fontSize:12,color:T.dim }}>
                      📍 {app.shift.location} · 📅 {app.shift.shift_date} · 💰 ${app.shift.rate}/hr
                    </div>
                  )}
                </div>
                <span style={{
                  fontSize:11,fontWeight:700,padding:"3px 10px",borderRadius:20,textTransform:"uppercase",letterSpacing:0.5,
                  background: app.status==="accepted" ? T.mintDim : app.status==="declined" ? T.coralDim : T.amberDim,
                  color: app.status==="accepted" ? T.mintText : app.status==="declined" ? T.coral : T.amberText,
                  border: `1px solid ${app.status==="accepted" ? T.mint : app.status==="declined" ? T.coral : T.amber}`,
                }}>
                  {app.status || "Pending"}
                </span>
              </div>
              {app.message && (
                <div style={{ fontSize:12,color:T.dim,fontStyle:"italic",borderTop:`1px solid ${T.border}`,paddingTop:8 }}>
                  "{app.message}"
                </div>
              )}
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:8 }}>
                <div style={{ fontSize:11,color:T.dimmer }}>
                  Applied {new Date(app.created_at).toLocaleDateString("en-AU",{day:"numeric",month:"short",year:"numeric"})}
                </div>
                {(app.status === "pending" || !app.status) && (
                  <button onClick={async () => {
                    if (!window.confirm("Withdraw your application for this shift?")) return;
                    try {
                      const t = localStorage.getItem("ss_token");
                      await fetch(SUPA_URL + "/rest/v1/applications?id=eq." + app.id, {
                        method: "DELETE",
                        headers: { "apikey": SUPA_KEY, "Authorization": "Bearer " + t }
                      });
                      setMyApps(prev => prev.filter(a => a.id !== app.id));
                      const saved = JSON.parse(localStorage.getItem("ss_applied")||"[]");
                      localStorage.setItem("ss_applied", JSON.stringify(saved.filter(id => id !== app.shift_id)));
                    } catch(e) { console.warn(e); }
                  }} style={{ fontSize:12,color:T.coral,background:"transparent",border:`1px solid ${T.coral}`,borderRadius:6,padding:"4px 12px",cursor:"pointer",fontFamily:"'Outfit',sans-serif",fontWeight:600 }}>
                    Withdraw
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── OWNER APPLICATIONS VIEW ───────────────────────────────────────────────────
function OwnerShiftApplications({ shiftId, token }) {
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(()=>{
    const load = async () => {
      try {
        const res = await fetch(
          SUPA_URL + "/rest/v1/applications?shift_id=eq." + shiftId + "&order=created_at.asc",
          { headers: { "apikey": SUPA_KEY, "Authorization": "Bearer " + (token || SUPA_KEY) } }
        );
        const data = await res.json();
        if (Array.isArray(data)) setApps(data);
      } catch(e) { console.warn(e); }
      setLoading(false);
    };
    load();
  }, [shiftId, token]);

  const updateStatus = async (appId, newStatus) => {
    try {
      await fetch(SUPA_URL + "/rest/v1/applications?id=eq." + appId, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPA_KEY,
          "Authorization": "Bearer " + (token || SUPA_KEY),
          "Prefer": "return=minimal"
        },
        body: JSON.stringify({ status: newStatus })
      });
      setApps(prev => prev.map(a => a.id === appId ? Object.assign({}, a, {status: newStatus}) : a));

      if (newStatus === "accepted") {
        fetch("/api/notify-acceptance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ applicationId: appId }),
        }).catch(e => console.warn("notify-acceptance failed:", e));
      }
    } catch(e) { console.warn(e); }
  };
  
  if (loading) return React.createElement("div", { style:{color:T.dim,fontSize:13,padding:"8px 0"} }, "Loading applications...");
  if (apps.length === 0) return React.createElement("div", { style:{color:T.dim,fontSize:13,fontStyle:"italic"} }, "No applications yet.");

  return React.createElement("div", { style:{marginTop:12,display:"flex",flexDirection:"column",gap:8} },
    apps.map((app,i) => React.createElement("div", {
      key:i,
      style:{ background:T.bg,borderRadius:8,padding:"12px 14px",border:`1px solid ${T.border}` }
    },
      React.createElement("div", { style:{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8} },
        React.createElement("div", null,
          React.createElement("div", { style:{fontSize:13,fontWeight:600,color:T.white,marginBottom:2} },
            app.pharmacist_id.slice(0,8) + "..."
          ),
          app.message ? React.createElement("div", { style:{fontSize:12,color:T.dim,fontStyle:"italic"} }, '"' + app.message + '"') : null,
          React.createElement("div", { style:{fontSize:11,color:T.dimmer,marginTop:3} },
            new Date(app.created_at).toLocaleDateString("en-AU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})
          )
        ),
        React.createElement("div", { style:{display:"flex",gap:6} },
          app.status === "pending" ? React.createElement(React.Fragment, null,
            React.createElement("button", {
              onClick: ()=>updateStatus(app.id,"accepted"),
              style:{ background:T.mintDim,color:T.mintText,border:`1px solid ${T.mint}`,borderRadius:6,padding:"5px 12px",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }
            }, "Accept"),
            React.createElement("button", {
              onClick: ()=>updateStatus(app.id,"declined"),
              style:{ background:T.coralDim,color:T.coral,border:`1px solid ${T.coral}`,borderRadius:6,padding:"5px 12px",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }
            }, "Decline")
          ) : React.createElement("span", {
            style:{
              fontSize:11,fontWeight:700,padding:"4px 10px",borderRadius:20,
              background: app.status==="accepted"?T.mintDim:T.coralDim,
              color: app.status==="accepted"?T.mintText:T.coral,
              textTransform:"uppercase",letterSpacing:0.5
            }
          }, app.status)
        )
      )
    ))
  );
}

// ── APPLICANT CARD ────────────────────────────────────────────────────────────
function ApplicantCard({ app, shift, onUpdateStatus }) {
  const [profile, setProfile] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const loadProfile = async () => {
    if (profile || loadingProfile) { setExpanded(!expanded); return; }
    setLoadingProfile(true);
    try {
      const token = localStorage.getItem("ss_token") || SUPA_KEY;
      const res = await fetch(
        SUPA_URL + "/rest/v1/profiles?id=eq." + app.pharmacist_id + "&select=*",
        { headers: { "apikey": SUPA_KEY, "Authorization": "Bearer " + token } }
      );
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const p = data[0];
        const meta = app.pharmacist_metadata || {};
        setProfile({
          ...p,
          ahpra_number: p.ahpra_number || meta.ahpra_number || "",
          phone: p.phone || meta.phone || "",
          full_name: p.full_name || meta.full_name || "",
        });
      }
    } catch(e) { console.warn(e); }
    setLoadingProfile(false);
    setExpanded(true);
  };

  return (
    <div style={{ background:T.bgCard,border:`1px solid ${expanded?T.amber:T.border}`,borderRadius:12,padding:"20px 22px",transition:"border-color 0.2s" }}>
      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:12,marginBottom:12 }}>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700,fontSize:15,color:T.white,marginBottom:3 }}>
            {shift ? shift.pharmacy_name : "Your Shift"}
          </div>
          <div style={{ fontSize:12,color:T.dim,marginBottom:6 }}>
            {shift ? ("📅 " + shift.shift_date + " · 💰 $" + shift.rate + "/hr · " + shift.software) : ""}
          </div>
          {app.message ? (
            <div style={{ fontSize:13,color:T.dim,fontStyle:"italic",padding:"8px 12px",background:T.bg,borderRadius:6,marginBottom:8 }}>
              "{app.message}"
            </div>
          ) : null}
          <div style={{ fontSize:11,color:T.dimmer }}>
            Applied {new Date(app.created_at).toLocaleDateString("en-AU",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}
          </div>
        </div>
        <div style={{ display:"flex",flexDirection:"column",gap:8,alignItems:"flex-end" }}>
          {app.status === "pending" || !app.status ? (
            <div style={{ display:"flex",gap:8 }}>
              <button onClick={()=>onUpdateStatus(app.id,"accepted")}
                style={{ background:T.mintDim,color:T.mintText,border:"1px solid " + T.mint,borderRadius:7,padding:"8px 16px",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
                ✓ Accept
              </button>
              <button onClick={()=>onUpdateStatus(app.id,"declined")}
                style={{ background:T.coralDim,color:T.coral,border:"1px solid " + T.coral,borderRadius:7,padding:"8px 16px",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
                ✕ Decline
              </button>
            </div>
          ) : (
            <span style={{
              fontSize:12,fontWeight:700,padding:"6px 14px",borderRadius:20,textTransform:"uppercase",letterSpacing:0.5,
              background: app.status==="accepted"?T.mintDim:T.coralDim,
              color: app.status==="accepted"?T.mintText:T.coral,
              border: "1px solid " + (app.status==="accepted"?T.mint:T.coral),
            }}>
              {app.status==="accepted" ? "✓ Accepted" : "✕ Declined"}
            </span>
          )}
          <button onClick={loadProfile}
            style={{ background:"transparent",border:"1px solid " + T.border,color:T.amber,borderRadius:7,padding:"6px 14px",fontSize:12,fontWeight:600,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
            {loadingProfile ? "Loading..." : expanded ? "▲ Hide Profile" : "▼ View Profile"}
          </button>
        </div>
      </div>

      {expanded && (
        <div style={{ borderTop:"1px solid " + T.border,paddingTop:16,marginTop:4 }}>
          {profile ? (
            <div>
              <div style={{ fontSize:12,fontWeight:700,color:T.amber,marginBottom:12,letterSpacing:0.5 }}>PHARMACIST DETAILS</div>
              <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:14 }}>
                {[
                  ["👤 Full Name", profile.full_name || "Not provided"],
                  ["📱 Phone", profile.phone || "Not provided"],
                  ["🖥 Software", profile.software || profile.skills || "Not specified"],
                  ["💰 Min Rate", profile.min_rate ? "$" + profile.min_rate + "/hr" : "Not specified"],
                  ["✈ Travel", profile.open_to_travel ? "Yes — open to travel" : "No"],
                  ["📍 Regions", profile.regions || (Array.isArray(profile.available_regions) ? profile.available_regions.join(", ") : profile.available_regions) || "Not specified"],
                ].map(function(item) {
                  return (
                    <div key={item[0]} style={{ background:T.bg,borderRadius:8,padding:"10px 12px" }}>
                      <div style={{ fontSize:10,color:T.dimmer,marginBottom:3,textTransform:"uppercase",letterSpacing:0.5 }}>{item[0]}</div>
                      <div style={{ fontSize:13,color:T.white,fontWeight:500 }}>{item[1]}</div>
                    </div>
                  );
                })}
              </div>
              <div style={{ background: profile.ahpra_number ? "rgba(0,229,176,0.06)" : T.bg, border:"1px solid " + (profile.ahpra_number ? T.mint : T.border),borderRadius:10,padding:"14px 16px",marginBottom:12 }}>
                <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:10 }}>
                  <div>
                    <div style={{ fontSize:11,fontWeight:700,color:profile.ahpra_number?T.mint:T.dimmer,letterSpacing:0.8,textTransform:"uppercase",marginBottom:4 }}>
                      {profile.ahpra_number ? "✓ AHPRA Registration" : "⚠ AHPRA Registration"}
                    </div>
                    <div style={{ fontSize:15,fontWeight:700,color:T.white,letterSpacing:1 }}>
                      {profile.ahpra_number || "Not provided"}
                    </div>
                    {profile.ahpra_number && (
                      <div style={{ fontSize:11,color:T.dim,marginTop:4 }}>
                        Always verify registration status before confirming a shift.
                      </div>
                    )}
                  </div>
                  {profile.ahpra_number && (
                    <button
                      onClick={()=>window.open("https://www.ahpra.gov.au/Registration/Registers-of-Practitioners.aspx","_blank")}
                      style={{ background:T.mint,color:"#000",border:"none",borderRadius:8,padding:"10px 18px",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif",whiteSpace:"nowrap" }}>
                      🔍 Verify on AHPRA →
                    </button>
                  )}
                </div>
              </div>
              <div style={{ fontSize:11,color:T.dimmer,lineHeight:1.6 }}>
                ⚠ It is your responsibility as the pharmacy owner to verify AHPRA registration before engaging this pharmacist.
              </div>
            </div>
          ) : (
            <div style={{ textAlign:"center",padding:"16px 0",color:T.dim,fontSize:13 }}>
              No profile found for this pharmacist. They may not have completed their registration.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── OWNER APPLICATIONS DASHBOARD ─────────────────────────────────────────────
function OwnerApplicationsDashboard({ user, token, shifts }) {
  const { loadShifts } = useApp();
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);

  const myShifts = shifts.filter(s => s.owner_id === user.id);
  const myActiveShiftIds = new Set(myShifts.filter(isLiveShift).map(s => s.id));

  useEffect(()=>{
    if (myShifts.length === 0) { setLoading(false); return; }
    const ids = myShifts.map(s => s.id);
    const load = async () => {
      try {
        const sessionToken = localStorage.getItem("ss_token") || SUPA_KEY;
        const res = await fetch(
          SUPA_URL + "/rest/v1/applications?shift_id=in.(" + ids.join(",") + ")&order=created_at.desc&limit=500",
          { headers: {
              "apikey": SUPA_KEY,
              "Authorization": "Bearer " + sessionToken,
              "Range": "0-499"
          }}
        );
        const data = await res.json();
        if (Array.isArray(data)) setApps(data);
      } catch(e) { console.warn(e); }
      setLoading(false);
    };
    load();
  }, [token]);

  const updateStatus = async (appId, newStatus) => {
    try {
      await fetch(SUPA_URL + "/rest/v1/applications?id=eq." + appId, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPA_KEY,
          "Authorization": "Bearer " + (token || SUPA_KEY),
          "Prefer": "return=minimal"
        },
        body: JSON.stringify({ status: newStatus })
      });
      setApps(prev => prev.map(a => a.id === appId ? Object.assign({}, a, {status: newStatus}) : a));

      // Email the pharmacist ("Shift confirmed") and the owner ("Shift filled").
      if (newStatus === "accepted") {
        fetch("/api/notify-acceptance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ applicationId: appId }),
        }).catch(e => console.warn("notify-acceptance failed:", e));
      }
    } catch(e) { console.warn(e); }
  };

  const closeShift = async (shiftId) => {
    if (!window.confirm("Mark this shift as filled? It will be removed from the live board and no further applications will be accepted.")) return;
    try {
      await updateShiftStatus(token, shiftId, "filled");
      setApps(prev => prev.filter(a => a.shift_id !== shiftId));
      loadShifts();
    } catch(e) {
      console.warn("Mark as filled failed:", e);
      window.alert("Couldn't mark this shift as filled: " + e.message);
    }
  };

  const withdrawShift = async (shiftId) => {
    if (!window.confirm("Withdraw this shift? It will be removed from the live board and all applications will be cancelled.")) return;
    try {
      await updateShiftStatus(token, shiftId, "withdrawn");
      const del = await fetch(SUPA_URL + "/rest/v1/applications?shift_id=eq." + shiftId, {
        method: "DELETE",
        headers: {
          "apikey": SUPA_KEY,
          "Authorization": "Bearer " + (token || SUPA_KEY),
        }
      });
      if (!del.ok) console.warn("Withdrawn, but applications weren't cleared:", del.status, await del.text());
      setApps(prev => prev.filter(a => a.shift_id !== shiftId));
      loadShifts();
    } catch(e) {
      console.warn("Withdraw failed:", e);
      window.alert("Couldn't withdraw this shift: " + e.message);
    }
  };

  return (
    <div style={{ animation:"fadeUp 0.3s ease" }}>
      <div style={{ fontFamily:"'Playfair Display',serif",fontSize:28,color:T.white,marginBottom:6 }}>Applications Received</div>
      <div style={{ fontSize:14,color:T.dim,marginBottom:28 }}>Review and respond to pharmacists who have applied for your shifts.</div>
      {loading ? (
        <div style={{ textAlign:"center",padding:"40px 0",color:T.dim }}>Loading...</div>
      ) : apps.filter(app => myActiveShiftIds.has(app.shift_id)).length === 0 ? (
        <div style={{ textAlign:"center",padding:"60px 20px" }}>
          <div style={{ fontSize:48,marginBottom:10,opacity:0.4 }}>📋</div>
          <div style={{ fontFamily:"'Playfair Display',serif",fontSize:22,color:T.white,marginBottom:8 }}>No applications yet</div>
          <div style={{ fontSize:14,color:T.dim }}>Applications will appear here when pharmacists apply for your shifts.</div>
        </div>
      ) : (
        <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
          {[...new Set(apps.filter(app => myActiveShiftIds.has(app.shift_id)).map(a => a.shift_id))].map(shiftId => {
            const shift = myShifts.find(s => s.id === shiftId);
            const shiftApps = apps.filter(a => a.shift_id === shiftId);
            return (
              <div key={shiftId}>
                {shift && (
                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8,padding:"10px 14px",background:"rgba(255,255,255,0.03)",borderRadius:8,border:`1px solid ${T.border}` }}>
                    <div style={{ fontSize:13,fontWeight:700,color:T.white }}>
                      {shift.pharmacy_name} · 📅 {shift.shift_date}
                      <span style={{ fontSize:11,color:T.dim,fontWeight:400,marginLeft:8 }}>{shiftApps.length} application{shiftApps.length!==1?"s":""}</span>
                    </div>
                    <div style={{ display:"flex", gap:8 }}>
                      <button onClick={() => closeShift(shiftId)}
                        style={{ fontSize:11,color:T.mint,background:"transparent",border:`1px solid ${T.mint}`,borderRadius:6,padding:"4px 12px",cursor:"pointer",fontFamily:"'Outfit',sans-serif",fontWeight:600 }}>
                        ✓ Mark as Filled
                      </button>
                      <button onClick={() => withdrawShift(shiftId)}
                        style={{ fontSize:11,color:T.coral,background:"transparent",border:`1px solid ${T.coral}`,borderRadius:6,padding:"4px 12px",cursor:"pointer",fontFamily:"'Outfit',sans-serif",fontWeight:600 }}>
                        ✕ Withdraw
                      </button>
                    </div>
                  </div>
                )}
                {shiftApps.map((app,i) => (
                  <ApplicantCard key={i} app={app} shift={shift} onUpdateStatus={updateStatus} />
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Shared app context
// ============================================================================
const insertProfileFromMeta = async (userData, token) => {
  const meta = userData.user_metadata || {};
  const role = meta.role || "pharmacist";
  if (role === "roster_manager") {
    const payload = {
      id: userData.id,
      full_name: meta.full_name || "",
      phone: meta.phone || "",
      role: "roster_manager",
      email: userData.email,
    };
    await fetch(`${SUPA_URL}/rest/v1/profiles?id=eq.${userData.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPA_KEY,
        "Authorization": `Bearer ${token}`,
        "Prefer": "return=minimal",
      },
      body: JSON.stringify(payload),
    });
    return;
  }
  if (!meta.ahpra_number) return;
  const payload = {
    id: userData.id,
    full_name: meta.full_name || "",
    ahpra_number: meta.ahpra_number || "",
    phone: meta.phone || "",
    software: meta.software || "",
    role: "pharmacist",
    email: userData.email,
  };
  await fetch(`${SUPA_URL}/rest/v1/profiles?id=eq.${userData.id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPA_KEY,
      "Authorization": `Bearer ${token}`,
      "Prefer": "return=minimal",
    },
    body: JSON.stringify(payload),
  });
};

const AppContext = createContext(null);
const useApp = () => useContext(AppContext);

function AppProvider({ children }) {
  const [applied, setApplied]     = useState(new Set());
  const [toast, setToast]         = useState("");
  const [liveCount, setLiveCount] = useState(0);
  const [pulse, setPulse]         = useState(false);
  const [showAuth, setShowAuth]   = useState(false);
  const [user, setUser]           = useState(null);
  const [token, setToken]         = useState(null);
  const [shifts, setShifts]       = useState([]);
  const [confirmedEmail, setConfirmedEmail] = useState(false);
  const [legalDoc, setLegalDoc]   = useState(null);
  const [applyTarget, setTarget]  = useState(null);
  const [pendingRole, setPendingRole] = useState("pharmacist");
  const navigate = useNavigate();

  const openAuthAs = (role) => { setPendingRole(role); setShowAuth(true); };

  useEffect(()=>{
    const init = async () => {
      try {
        const t = localStorage.getItem("ss_token");
        const u = localStorage.getItem("ss_user");
        if (t && u) { setToken(t); setUser(JSON.parse(u)); }

        // Handle email confirmation redirect
        const urlParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace('#', ''));
        const accessToken = hashParams.get('access_token') || urlParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token') || urlParams.get('refresh_token');
        const type = hashParams.get('type') || urlParams.get('type');

        if (accessToken && type === 'signup') {
          try {
            const userRes = await fetch(`${SUPA_URL}/auth/v1/user`, {
              headers: { "apikey": SUPA_KEY, "Authorization": `Bearer ${accessToken}` }
            });
            const userData = await userRes.json();
            if (userData.id) {
              localStorage.setItem("ss_token", accessToken);
              localStorage.setItem("ss_user", JSON.stringify(userData));
              if (refreshToken) localStorage.setItem("ss_refresh_token", refreshToken);
              setToken(accessToken);
              setUser(userData);
              await insertProfileFromMeta(userData, accessToken);
              navigate("/browse");
              setTimeout(() => showToast("✓ Email confirmed! Welcome to ScriptShift WA."), 500);
            }
          } catch(e) { console.warn("Auth callback error:", e); }
        }

        // Shift rows for paid listings are now written server-side by the Stripe
        // webhook once payment actually succeeds. The client no longer holds a
        // pending shift in localStorage, so nothing is inserted here.
        //
        // Clear any stale ss_pending_shift left over from the previous
        // Payment-Link flow, so an abandoned checkout can't post a free shift on
        // the next page load.
        try { localStorage.removeItem("ss_pending_shift"); } catch(e) {}

        const params = new URLSearchParams(window.location.search);
        if (params.get("payment") === "success") {
          window.history.replaceState({}, "", window.location.pathname);
          setTimeout(() => setToast("🎉 Payment confirmed! Your shift is now live."), 800);
        } else if (params.get("payment") === "cancelled") {
          window.history.replaceState({}, "", window.location.pathname);
          setTimeout(() => setToast("Checkout cancelled — your shift was not posted."), 500);
        }

        const savedApplied = JSON.parse(localStorage.getItem("ss_applied") || "[]");
        if (savedApplied.length > 0) setApplied(new Set(savedApplied));
      } catch(e) { console.warn("Session restore error:", e); }
    };
    init();
  },[]);

  const loadShifts = async () => {
    try {
      const sessionToken = localStorage.getItem("ss_token") || SUPA_KEY;
      const res = await fetch(
        SUPA_URL + "/rest/v1/shifts?order=shift_date.desc&limit=500",
        { headers: { "apikey": SUPA_KEY, "Authorization": "Bearer " + sessionToken, "Range": "0-499" } }
      );
      const data = await res.json();
      if (Array.isArray(data)) { setShifts(data); setLiveCount(data.filter(isLiveShift).length); }
    } catch(e) { console.warn("Shifts fetch error:", e); }
  };

  useEffect(()=>{
    loadShifts();
    const interval = setInterval(loadShifts, 30000);
    return () => clearInterval(interval);
  },[]);

  useEffect(()=>{
    const t = setInterval(()=>{ if(Math.random()>0.7){ setPulse(true); setTimeout(()=>setPulse(false),700); }},8000);
    return ()=>clearInterval(t);
  },[]);

  const showToast = (msg) => { setToast(msg); setTimeout(()=>setToast(""),3500); };

  const handleAuthSuccess = async (data) => {
    if (data.needsConfirmation) {
      setShowAuth(false); setConfirmedEmail(true);
      showToast("📧 Check your email to confirm your account!");
      return;
    }
    setUser(data.user); setToken(data.access_token);
    if (data.refresh_token) {
      try { localStorage.setItem("ss_refresh_token", data.refresh_token); } catch(e) {}
    }
    setShowAuth(false);
    navigate("/browse");
    showToast("✓ Welcome to ScriptShift WA!");
  };

  const refreshSession = async () => {
    const refreshToken = localStorage.getItem("ss_refresh_token");
    if (!refreshToken) return null;
    try {
      const res = await fetch(`${SUPA_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "apikey": SUPA_KEY },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      const data = await res.json();
      if (data.access_token) {
        localStorage.setItem("ss_token", data.access_token);
        localStorage.setItem("ss_user", JSON.stringify(data.user));
        if (data.refresh_token) localStorage.setItem("ss_refresh_token", data.refresh_token);
        setToken(data.access_token);
        setUser(data.user);
        return data.access_token;
      }
    } catch(e) { console.warn("Token refresh failed:", e); }
    return null;
  };

  const getValidToken = async () => {
    const t = localStorage.getItem("ss_token");
    if (!t) return null;
    try {
      const res = await fetch(`${SUPA_URL}/auth/v1/user`, {
        headers: { "apikey": SUPA_KEY, "Authorization": `Bearer ${t}` }
      });
      if (res.status === 401) return await refreshSession();
      return t;
    } catch(e) { return t; }
  };

  const handleSignOut = async () => {
    if (token) await supaSignOut(token);
    try { localStorage.removeItem("ss_token"); localStorage.removeItem("ss_user"); localStorage.removeItem("ss_refresh_token"); } catch(e) {}
    setUser(null); setToken(null);
    showToast("Signed out successfully.");
    navigate("/browse");
  };

  const handleApply = (shift) => { if (!user) { setShowAuth(true); return; } setTarget(shift); };

 const confirmApply = async (msg) => {
    const shiftId = applyTarget.id;
    const userId = user?.id;
    if (!userId) return;
    try {
      const res = await fetch(SUPA_URL + "/rest/v1/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPA_KEY,
          "Authorization": "Bearer " + token,
          "Prefer": "return=representation"
        },
        body: JSON.stringify({ shift_id: shiftId, pharmacist_id: userId, message: msg || "", status: "pending" })
      });
      const result = await res.json();
      if (!res.ok) { console.warn("Apply failed:", result); showToast("Error submitting application. Please try again."); return; }
      try {
        const appliedList = JSON.parse(localStorage.getItem("ss_applied") || "[]");
        appliedList.push(shiftId);
        localStorage.setItem("ss_applied", JSON.stringify(appliedList));
      } catch(e) {}
      await fetch(SUPA_URL + "/rest/v1/rpc/increment_applicant_count", {
        method: "POST",
        headers: { "Content-Type": "application/json", "apikey": SUPA_KEY, "Authorization": "Bearer " + token },
        body: JSON.stringify({ shift_id_input: shiftId })
      });
    } catch(e) { console.warn("Apply error:", e); }
    setApplied(prev=>new Set([...prev,shiftId]));
    setTarget(null);
    loadShifts();
    showToast("Application sent — the pharmacy owner has been notified.");
  };
  
  const value = {
    applied, toast, liveCount, pulse, showAuth, setShowAuth,
    user, token, shifts, confirmedEmail, setConfirmedEmail,
    legalDoc, setLegalDoc, applyTarget, setTarget,
    loadShifts, showToast, handleAuthSuccess, handleSignOut,
    handleApply, confirmApply, getValidToken,
    pendingRole, openAuthAs,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

// ============================================================================
// /for-pharmacists landing page
// ============================================================================
function ForPharmacists() {
  const s = {
    page:{ maxWidth:960,margin:"0 auto",padding:"60px 24px 80px",fontFamily:"'Outfit',sans-serif",color:T.white },
    hero:{ textAlign:"center",padding:"24px 0 48px" },
    h1:{ fontFamily:"'Playfair Display',serif",fontSize:"2.25rem",lineHeight:1.2,marginBottom:10,fontWeight:900 },
    sub:{ fontSize:"1.05rem",color:T.dim,maxWidth:620,margin:"0 auto 32px",lineHeight:1.7 },
    cta:{ display:"inline-block",background:T.amber,color:"#000",padding:"14px 30px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem",fontFamily:"'Outfit',sans-serif" },
    ctaSecondary:{ display:"inline-block",background:"transparent",color:T.amber,border:`2px solid ${T.amber}`,padding:"12px 28px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem",fontFamily:"'Outfit',sans-serif" },
    section:{ padding:"40px 0" },
    h2:{ fontFamily:"'Playfair Display',serif",fontSize:"1.75rem",marginBottom:12,textAlign:"center" },
    grid:{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:18 },
    step:{ background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:12,padding:22 },
    stepNum:{ display:"inline-flex",alignItems:"center",justifyContent:"center",width:30,height:30,borderRadius:"50%",background:T.amber,color:"#000",fontWeight:800,marginBottom:10 },
    list:{ listStyle:"none",padding:0,maxWidth:720,margin:"0 auto" },
    li:{ padding:"12px 0 12px 28px",borderBottom:`1px solid ${T.border}`,position:"relative",lineHeight:1.6,color:T.dim },
    finalCta:{ textAlign:"center",padding:"48px 24px",background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:16,marginTop:20 },
    ctaGroup:{ display:"flex",gap:14,justifyContent:"center",flexWrap:"wrap",marginTop:20 },
  };
  return (
  <div style={s.page}>
    <Helmet>
      <title>Find Locum Pharmacist Shifts in WA | ScriptShift WA</title>
      <meta name="description" content="Browse and claim locum shifts across Western Australia. AHPRA-registered pharmacists only. Always free for pharmacists." />
      <link rel="canonical" href="https://www.scriptshiftwa.com.au/for-pharmacists" />
    </Helmet>
    <section style={s.hero}>
        <h1 style={s.h1}>Locum pharmacist shifts across Western Australia — on your terms.</h1>
        <p style={s.sub}>ScriptShift WA is the shift marketplace built for AHPRA-registered pharmacists in WA. Browse available shifts, set your availability, and get paid for the work you choose. Free for pharmacists — always.</p>
        <Link to="/browse" style={s.cta}>Create your free profile</Link>
      </section>

      <section style={s.section}>
        <h2 style={s.h2}>How it works</h2>
        <div style={s.grid}>
          {[
            ["1","Register in minutes","Create a free profile using your AHPRA registration details. No lengthy forms, no gatekeeping."],
            ["2","Browse shifts near you","See available locum shifts across Perth, regional WA, and remote areas — filtered by date, location, and pharmacy type."],
            ["3","Claim and confirm","Accept shifts that work for you. You'll receive shift details, pharmacy software type, and any access requirements before you show up."],
            ["4","Work and get paid","Complete the shift. Payment is agreed and made directly between you and the pharmacy owner — typically paid after the shift."],
          ].map(([n,t,p])=>(
            <div key={n} style={s.step}>
              <span style={s.stepNum}>{n}</span>
              <h3 style={{margin:"8px 0",fontSize:"1.1rem"}}>{t}</h3>
              <p style={{color:T.dim,lineHeight:1.5,margin:0,fontSize:13}}>{p}</p>
            </div>
          ))}
        </div>
      </section>

      <section style={s.section}>
        <h2 style={s.h2}>Why pharmacists choose ScriptShift WA</h2>
        <ul style={s.list}>
          {[
            ["Free for pharmacists.","Browsing, applying, and managing your profile costs nothing — there are no fees on the pharmacist side, ever."],
            ["Work when you want.","Pick up single shifts or blocks — no lock-in, no agency fees."],
            ["WA-specific.","Built for the WA pharmacy landscape, including Fred Dispense, Minfos, and WA Schedule 8 permit requirements."],
            ["Full shift visibility.","Know the pharmacy, the software, the hours, and the rate before you commit."],
            ["AHPRA-verified.","Every user on the platform is a registered pharmacist — you're working with peers."],
          ].map(([b,d])=>(
            <li key={b} style={s.li}><strong style={{color:T.white}}>{b}</strong> {d}</li>
          ))}
        </ul>
      </section>

      <section style={s.finalCta}>
        <h2 style={{...s.h2,marginBottom:10}}>Ready to pick up your next shift?</h2>
        <p style={{color:T.dim}}>Join WA pharmacists already on the platform.</p>
        <div style={s.ctaGroup}>
          <Link to="/browse" style={s.cta}>Create free profile</Link>
          <Link to="/browse" style={s.ctaSecondary}>Browse available shifts</Link>
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// /for-pharmacy-owners landing page
// ============================================================================
function ForPharmacyOwners() {
  // This page is a pricing/marketing page, so it is never shown inside the iOS app.
  if (IS_IOS_APP) return <Navigate to="/browse" replace />;
  const s = {
    page:{ maxWidth:960,margin:"0 auto",padding:"60px 24px 80px",fontFamily:"'Outfit',sans-serif",color:T.white },
    hero:{ textAlign:"center",padding:"24px 0 48px" },
    h1:{ fontFamily:"'Playfair Display',serif",fontSize:"2.25rem",lineHeight:1.2,marginBottom:10,fontWeight:900 },
    sub:{ fontSize:"1.05rem",color:T.dim,maxWidth:620,margin:"0 auto 32px",lineHeight:1.7 },
    cta:{ display:"inline-block",background:T.amber,color:"#000",padding:"14px 30px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem",fontFamily:"'Outfit',sans-serif" },
    ctaSecondary:{ display:"inline-block",background:"transparent",color:T.amber,border:`2px solid ${T.amber}`,padding:"12px 28px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem",fontFamily:"'Outfit',sans-serif" },
    section:{ padding:"40px 0" },
    h2:{ fontFamily:"'Playfair Display',serif",fontSize:"1.75rem",marginBottom:12,textAlign:"center" },
    grid:{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:18 },
    step:{ background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:12,padding:22 },
    stepNum:{ display:"inline-flex",alignItems:"center",justifyContent:"center",width:30,height:30,borderRadius:"50%",background:T.amber,color:"#000",fontWeight:800,marginBottom:10 },
    list:{ listStyle:"none",padding:0,maxWidth:720,margin:"0 auto" },
    li:{ padding:"12px 0 12px 28px",borderBottom:`1px solid ${T.border}`,position:"relative",lineHeight:1.6,color:T.dim },
    finalCta:{ textAlign:"center",padding:"48px 24px",background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:16,marginTop:20 },
    ctaGroup:{ display:"flex",gap:14,justifyContent:"center",flexWrap:"wrap",marginTop:20 },
    priceRow:{ display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12,maxWidth:560,margin:"0 auto" },
    priceCard:{ background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:12,padding:"18px 12px",textAlign:"center" },
  };
 return (
  <div style={s.page}>
    <Helmet>
      <title>Hire a Locum Pharmacist in WA | ScriptShift WA</title>
      <meta name="description" content="Post locum pharmacist shifts and find AHPRA-registered cover across Western Australia. Listing fees from $9 per day. First shift free for new pharmacy owners." />
      <link rel="canonical" href="https://www.scriptshiftwa.com.au/for-pharmacy-owners" />
    </Helmet>
    <section style={s.hero}>
       <h1 style={s.h1}>Find a qualified locum pharmacist in WA — your first shift post is free.</h1>
        <p style={s.sub}>ScriptShift WA connects pharmacy owners and managers with AHPRA-registered locum pharmacists across Western Australia. Post a shift in minutes, fill it fast — and your first posting is on us. No payment details required.</p>
        <Link to="/post" style={s.cta}>Post your first shift free</Link>
      </section>

      <section style={s.section}>
        <h2 style={s.h2}>Simple per-day pricing</h2>
        <p style={{...s.sub,marginBottom:24}}>You pay a listing fee for each day your shift is advertised. No bundles, no commission, no subscription — just the daily rate multiplied by the number of days.</p>
        <div style={s.priceRow}>
          {SHIFT_TYPES.map(t=>(
            <div key={t} style={s.priceCard}>
              <div style={{ fontSize:15,fontWeight:700,color:T.white,marginBottom:4 }}>{t}</div>
              <div style={{ fontFamily:"'Playfair Display',serif",fontSize:26,color:T.amber,lineHeight:1 }}>${DAILY_RATE[t]}</div>
              <div style={{ fontSize:11,color:T.dimmer,marginTop:4 }}>per listing day</div>
            </div>
          ))}
        </div>
        <p style={{ textAlign:"center",fontSize:12,color:T.dimmer,marginTop:16 }}>
          Example: a 3-day standard block is 3 × $9 = $27 AUD. All prices GST inclusive.
        </p>
      </section>

      <section style={s.section}>
        <h2 style={s.h2}>How it works</h2>
        <div style={s.grid}>
          {[
            ["1","Post your shift — first one's free","Enter the date, hours, location, dispensing software, and rate. Takes under two minutes, and your first posting costs nothing."],
            ["2","Pharmacists apply","AHPRA-verified pharmacists in your area see your listing and express interest directly."],
            ["3","Confirm your cover","Review profiles, select your preferred pharmacist, and confirm the booking — all within the platform."],
            ["4","Done.","Your shift is covered. Pay your locum pharmacist directly after the shift — rates are agreed upfront when posting."],
          ].map(([n,t,p])=>(
            <div key={n} style={s.step}>
              <span style={s.stepNum}>{n}</span>
              <h3 style={{margin:"8px 0",fontSize:"1.1rem"}}>{t}</h3>
              <p style={{color:T.dim,lineHeight:1.5,margin:0,fontSize:13}}>{p}</p>
            </div>
          ))}
        </div>
      </section>

     <section style={s.section}>
        <h2 style={s.h2}>Why pharmacy owners use ScriptShift WA</h2>
        <ul style={s.list}>
          {[
            ["Your first shift is free.","Try the platform with zero risk — post your first shift at no cost, no payment details needed."],
            ["No agency middlemen.","Connect directly with locum pharmacists — no commission markups, no phone tag with a recruiter."],
            ["AHPRA-verified pharmacists only.","Every pharmacist on the platform has current, confirmed registration."],
            ["Fast turnaround.","Post an urgent gap today and have it filled within hours for most Perth metro locations."],
            ["Transparent pricing.","A flat daily listing fee. You set the pharmacist's hourly rate. No hidden fees, no commission."],
            ["WA-specific platform.","Pharmacists listed understand WA Poisons Act requirements, S8 permit access, and local dispensing software."],
          ].map(([b,d])=>(
            <li key={b} style={s.li}><strong style={{color:T.white}}>{b}</strong> {d}</li>
          ))}
        </ul>
      </section>

      <section style={s.finalCta}>
       <h2 style={{...s.h2,marginBottom:10}}>Short-staffed? Your first shift post is free.</h2>
        <p style={{color:T.dim}}>It takes two minutes, costs nothing to try, and WA locum pharmacists are waiting.</p>
        <div style={s.ctaGroup}>
          <Link to="/post" style={s.cta}>Post your first shift free</Link>
          <Link to="/post" style={s.ctaSecondary}>Learn more about pricing</Link>
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// /for-roster-managers landing page
// ============================================================================
function ForRosterManagers() {
  const { openAuthAs } = useApp();
  // HR Managers exist to post shifts, which the iOS app doesn't offer, so this page is hidden there.
  if (IS_IOS_APP) return <Navigate to="/browse" replace />;
  const s = {
    page:{ maxWidth:960,margin:"0 auto",padding:"60px 24px 80px",fontFamily:"'Outfit',sans-serif",color:T.white },
    hero:{ textAlign:"center",padding:"24px 0 48px" },
    h1:{ fontFamily:"'Playfair Display',serif",fontSize:"2.25rem",lineHeight:1.2,marginBottom:10,fontWeight:900 },
    sub:{ fontSize:"1.05rem",color:T.dim,maxWidth:620,margin:"0 auto 32px",lineHeight:1.7 },
    cta:{ display:"inline-block",background:T.mint,color:"#000",padding:"14px 30px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem",fontFamily:"'Outfit',sans-serif",border:"none",cursor:"pointer" },
    ctaSecondary:{ display:"inline-block",background:"transparent",color:T.mintText,border:`2px solid ${T.mint}`,padding:"12px 28px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem",fontFamily:"'Outfit',sans-serif",cursor:"pointer" },
    section:{ padding:"40px 0" },
    h2:{ fontFamily:"'Playfair Display',serif",fontSize:"1.75rem",marginBottom:12,textAlign:"center" },
    grid:{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:18 },
    step:{ background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:12,padding:22 },
    stepNum:{ display:"inline-flex",alignItems:"center",justifyContent:"center",width:30,height:30,borderRadius:"50%",background:T.mint,color:"#000",fontWeight:800,marginBottom:10 },
    list:{ listStyle:"none",padding:0,maxWidth:720,margin:"0 auto" },
    li:{ padding:"12px 0 12px 28px",borderBottom:`1px solid ${T.border}`,position:"relative",lineHeight:1.6,color:T.dim },
    finalCta:{ textAlign:"center",padding:"48px 24px",background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:16,marginTop:20 },
    ctaGroup:{ display:"flex",gap:14,justifyContent:"center",flexWrap:"wrap",marginTop:20 },
  };
  return (
  <div style={s.page}>
    <Helmet>
      <title>HR Manager Access | ScriptShift WA</title>
      <meta name="description" content="Register as an HR manager on ScriptShift WA to post shifts and book locum pharmacists on behalf of a pharmacy owner." />
      <link rel="canonical" href="https://www.scriptshiftwa.com.au/for-roster-managers" />
    </Helmet>
    <section style={s.hero}>
        <h1 style={s.h1}>Manage rosters for a pharmacy? Register as an HR Manager.</h1>
        <p style={s.sub}>If you handle staffing for a pharmacy owner — booking locums, filling gaps, coordinating cover — an HR Manager account lets you post shifts and manage applications on their behalf, without needing an AHPRA registration.</p>
        <button onClick={()=>openAuthAs("roster_manager")} style={s.cta}>Register as HR Manager →</button>
      </section>

      <section style={s.section}>
        <h2 style={s.h2}>How it works</h2>
        <div style={s.grid}>
          {[
            ["1","Register in minutes","Create a free account with just your name, email and phone — no AHPRA number required."],
            ["2","Get linked to a pharmacy","The pharmacy owner approves your account and links it to their pharmacy from their dashboard."],
            ["3","Post and manage shifts","Post locum shifts, review applications, and confirm bookings — all on the owner's behalf."],
            ["4","Owner stays in control","Shifts remain tied to the pharmacy owner's account. You handle the day-to-day; they retain full oversight."],
          ].map(([n,t,p])=>(
            <div key={n} style={s.step}>
              <span style={s.stepNum}>{n}</span>
              <h3 style={{margin:"8px 0",fontSize:"1.1rem"}}>{t}</h3>
              <p style={{color:T.dim,lineHeight:1.5,margin:0,fontSize:13}}>{p}</p>
            </div>
          ))}
        </div>
      </section>

      <section style={s.section}>
        <h2 style={s.h2}>Why pharmacies use HR Managers</h2>
        <ul style={s.list}>
          {[
            ["Delegate the admin.","Free up the pharmacy owner from day-to-day roster and locum coordination."],
            ["No AHPRA needed.","HR Managers aren't pharmacists — registration is quick, with just contact details."],
            ["Multi-pharmacy support.","One HR Manager account can be linked to more than one pharmacy owner."],
            ["Full visibility for owners.","Owners can review, approve or revoke manager access at any time."],
          ].map(([b,d])=>(
            <li key={b} style={s.li}><strong style={{color:T.white}}>{b}</strong> {d}</li>
          ))}
        </ul>
      </section>

      <section style={s.finalCta}>
        <h2 style={{...s.h2,marginBottom:10}}>Ready to manage rosters on ScriptShift WA?</h2>
        <p style={{color:T.dim}}>Register free — a pharmacy owner will link your account to get you started.</p>
        <div style={s.ctaGroup}>
          <button onClick={()=>openAuthAs("roster_manager")} style={s.cta}>Register as HR Manager →</button>
          <Link to="/for-pharmacy-owners" style={s.ctaSecondary}>I'm a Pharmacy Owner instead</Link>
        </div>
      </section>
    </div>
  );
}
// ============================================================================
// Header + Nav (Link-based routing)
// ============================================================================
function Header() {
  const { user, liveCount, pulse, handleSignOut, setShowAuth } = useApp();
  const navigate = useNavigate();
  return (
    <header className="ss-header" style={{ background:"rgba(14,15,19,0.95)",backdropFilter:"blur(12px)",borderBottom:`1px solid ${T.border}`,padding:"0 28px",height:60,display:"flex",alignItems:"center",justifyContent:"space-between",position:"sticky",top:0,zIndex:100 }}>
      <Link to="/" style={{ display:"flex",alignItems:"center",gap:10,textDecoration:"none",minWidth:0 }}>
        <img src="/symbol.svg" alt="ScriptShift" width={30} height={30} style={{ display:"block",flexShrink:0 }} />
        <span style={{ fontFamily:"'Playfair Display',serif",fontSize:20,fontWeight:900,color:T.white,whiteSpace:"nowrap" }}>Script<span style={{color:T.amber}}>Shift</span></span>
        <span className="ss-header-tag" style={{ fontSize:11,fontWeight:600,color:T.dim,borderLeft:`1px solid ${T.border}`,paddingLeft:10,letterSpacing:1 }}>WESTERN AUSTRALIA</span>
      </Link>
      <div className="ss-header-live" style={{ display:"flex",alignItems:"center",gap:7,background:pulse?"rgba(240,165,0,0.1)":T.bgCard,border:`1px solid ${pulse?T.amber:T.border}`,borderRadius:20,padding:"5px 14px",transition:"all 0.3s",fontSize:12,fontWeight:600,color:pulse?T.amber:T.dim }}>
        <span style={{ width:7,height:7,borderRadius:"50%",background:pulse?T.amber:T.mint,animation:"blink 1.6s infinite",display:"block" }}/>
        {liveCount} live
      </div>
      {user ? (
        <div style={{ display:"flex",alignItems:"center",gap:10 }}>
          <span onClick={()=>navigate("/profile")} style={{ fontSize:13,color:T.amber,cursor:"pointer",fontWeight:600 }}>
            👋 {user.user_metadata?.full_name?.split(" ")[0]||"Profile"}
          </span>
          <button onClick={handleSignOut} style={{ background:"transparent",border:`1px solid ${T.border}`,color:T.dim,borderRadius:7,padding:"7px 14px",fontSize:12,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>Sign Out</button>
        </div>
      ) : (
        <button onClick={()=>setShowAuth(true)} style={{ background:T.amber,color:"#000",border:"none",borderRadius:7,padding:"8px 18px",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
          Sign In / Register
        </button>
      )}
    </header>
  );
}

function NavBar() {
  const { user, applied, shifts, setShowAuth } = useApp();
  const location = useLocation();
  const navigate = useNavigate();

  const NAV = [
    { path:"/browse", l:"Browse Shifts" },
    { path:"/post", l:"Post a Shift" },
   { path:"/applications", l:`Applications${applied.size ? ` (${[...applied].filter(id => shifts.some(s => s.id === id && isLiveShift(s))).length || ""})` : ""}` },
    { path:"/profile", l: user ? (user.user_metadata?.full_name?.split(" ")[0]||"Profile") : "Sign In" },
  ].filter(n => !(IS_IOS_APP && n.path === "/post"));

  const isAppRoute = ["/browse","/post","/applications","/profile"].includes(location.pathname);
  if (!isAppRoute) return null;

  return (
    <nav style={{ borderBottom:`1px solid ${T.border}`,display:"flex",padding:"0 28px",overflowX:"auto" }}>
      {NAV.map(n=>(
        <button key={n.path}
          onClick={()=>{ if(n.path==="/profile"&&!user){ setShowAuth(true); return; } navigate(n.path); }}
          style={{ padding:"14px 18px",fontSize:13,fontWeight:location.pathname===n.path?600:400,color:location.pathname===n.path?T.amber:T.dimmer,background:"none",border:"none",borderBottom:location.pathname===n.path?`2px solid ${T.amber}`:"2px solid transparent",cursor:"pointer",whiteSpace:"nowrap",fontFamily:"'Outfit',sans-serif",transition:"color 0.15s" }}>
          {n.l}
        </button>
      ))}
    </nav>
  );
}

function Footer() {
  const { setShowAuth, setLegalDoc } = useApp();
  return (
    <footer style={{ background:T.bgCard,borderTop:`1px solid ${T.border}`,padding:"32px 28px",marginTop:40 }}>
      <div style={{ maxWidth:980,margin:"0 auto" }}>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:24,marginBottom:12 }}>
          <div>
            <div style={{ fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:900,color:T.white,marginBottom:6 }}>
              Script<span style={{color:T.amber}}>Shift</span> <span style={{fontSize:13,fontWeight:400,color:T.dim}}>Western Australia</span>
            </div>
            <div style={{ fontSize:12,color:T.dimmer,lineHeight:1.7 }}>
              Real-time pharmacy shift marketplace<br/>
              ScriptShift Technologies Pty Ltd<br/>
              ABN 21 698 500 542
            </div>
          </div>
          <div style={{ display:"flex",gap:40,flexWrap:"wrap" }}>
            <div>
              <div style={{ fontSize:11,fontWeight:700,color:T.dimmer,letterSpacing:1,textTransform:"uppercase",marginBottom:10 }}>Platform</div>
              <div style={{ marginBottom:8 }}><Link to="/for-pharmacists" style={{ fontSize:13,color:T.dim,textDecoration:"none" }}>For Pharmacists</Link></div>
              {!IS_IOS_APP && <div style={{ marginBottom:8 }}><Link to="/for-pharmacy-owners" style={{ fontSize:13,color:T.dim,textDecoration:"none" }}>For Pharmacy Owners</Link></div>}
              {!IS_IOS_APP && <div style={{ marginBottom:8 }}><Link to="/for-roster-managers" style={{ fontSize:13,color:T.dim,textDecoration:"none" }}>For HR Managers</Link></div>}
              <div style={{ marginBottom:8 }}><Link to="/browse" style={{ fontSize:13,color:T.dim,textDecoration:"none" }}>Browse Shifts</Link></div>
              {!IS_IOS_APP && <div style={{ marginBottom:8 }}><Link to="/post" style={{ fontSize:13,color:T.dim,textDecoration:"none" }}>Post a Shift</Link></div>}
              <div style={{ marginBottom:8 }}><span onClick={()=>setShowAuth(true)} style={{ fontSize:13,color:T.dim,cursor:"pointer" }}>Sign In / Register</span></div>
            </div>
            <div>
              <div style={{ fontSize:11,fontWeight:700,color:T.dimmer,letterSpacing:1,textTransform:"uppercase",marginBottom:10 }}>Legal</div>
              {[["Terms of Service","terms"],["Privacy Policy","privacy"],["Refund Policy","refund"]].filter(([,k])=>!(IS_IOS_APP && k==="refund")).map(([l,k])=>(
                <div key={k} style={{ marginBottom:8 }}>
                  <span onClick={()=>setLegalDoc(k)} style={{ fontSize:13,color:T.dim,cursor:"pointer" }}>{l}</span>
                </div>
              ))}
            </div>
            <div>
              <div style={{ fontSize:11,fontWeight:700,color:T.dimmer,letterSpacing:1,textTransform:"uppercase",marginBottom:10 }}>Contact</div>
              <div style={{ marginBottom:8 }}><span onClick={()=>window.location.href="mailto:hello@scriptshiftwa.com.au"} style={{ fontSize:13,color:T.amber,cursor:"pointer" }}>hello@scriptshiftwa.com.au</span></div>
              <div style={{ marginBottom:8 }}><span onClick={()=>window.open("https://scriptshiftwa.com.au","_blank")} style={{ fontSize:13,color:T.amber,cursor:"pointer" }}>scriptshiftwa.com.au</span></div>
              <div style={{ fontSize:13,color:T.dim }}>Perth, Western Australia</div>
            </div>
          </div>
        </div>
        <div style={{ borderTop:`1px solid ${T.border}`,paddingTop:16,display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:10 }}>
          <div style={{ fontSize:11,color:T.dimmer }}>© 2026 ScriptShift Technologies Pty Ltd. All rights reserved.</div>
          <div style={{ fontSize:11,color:T.dimmer,display:"flex",gap:16 }}>
            {[["Terms","terms"],["Privacy","privacy"],["Refunds","refund"]].filter(([,k])=>!(IS_IOS_APP && k==="refund")).map(([l,k])=>(
              <span key={k} onClick={()=>setLegalDoc(k)} style={{ cursor:"pointer",textDecoration:"underline" }}>{l}</span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}

// ============================================================================
// Browse view as a route
// ============================================================================
function BrowseRoute() {
  const { shifts, applied, handleApply, user, token, liveCount, loadShifts, setShowAuth } = useApp();
  const [regionFilter, setReg] = useState("All");
  const [typeFilter, setType] = useState("All");
  const navigate = useNavigate();

  const filtered = shifts.filter(s=>{
  if (!isLiveShift(s)) return false;
  if(regionFilter!=="All"&&s.region!==regionFilter) return false;
  if(typeFilter!=="All"&&s.type!==typeFilter) return false;
  return true;
});

  const markFilled = async (shiftId) => {
    if (!window.confirm("Mark this shift as filled? It will be removed from the live board and no further applications will be accepted.")) return;
    try {
      await updateShiftStatus(token, shiftId, "filled");
      loadShifts();
    } catch(e) {
      console.warn("Mark as filled failed:", e);
      window.alert("Couldn't mark this shift as filled: " + e.message);
    }
  };

  const withdrawShift = async (shiftId) => {
    if (!window.confirm("Withdraw this shift? It will be removed from the live board and all applications will be cancelled.")) return;
    try {
      await updateShiftStatus(token, shiftId, "withdrawn");
      const del = await fetch(SUPA_URL + "/rest/v1/applications?shift_id=eq." + shiftId, {
        method: "DELETE",
        headers: { "apikey": SUPA_KEY, "Authorization": "Bearer " + (token || SUPA_KEY) }
      });
      if (!del.ok) console.warn("Withdrawn, but applications weren't cleared:", del.status, await del.text());
      loadShifts();
    } catch(e) {
      console.warn("Withdraw failed:", e);
      window.alert("Couldn't withdraw this shift: " + e.message);
    }
  };

  return (
    <div style={{ maxWidth:980,margin:"0 auto",padding:"32px 20px 80px" }}>
      <div style={{ background:`linear-gradient(135deg, #111318 0%, #161A24 100%)`,border:`1px solid ${T.border}`,borderRadius:16,padding:"36px 32px",marginBottom:28,position:"relative",overflow:"hidden",animation:"fadeUp 0.4s ease" }}>
        <div style={{ position:"absolute",inset:0,backgroundImage:`linear-gradient(${T.border} 1px,transparent 1px),linear-gradient(90deg,${T.border} 1px,transparent 1px)`,backgroundSize:"40px 40px",opacity:0.3 }}/>
        <div style={{ position:"relative",zIndex:1 }}>
          <div style={{ fontSize:11,fontWeight:700,color:T.amber,letterSpacing:2,textTransform:"uppercase",marginBottom:12 }}>◆ Real-time · Western Australia</div>
          <div style={{ fontFamily:"'Playfair Display',serif",fontSize:36,fontWeight:900,lineHeight:1.15,marginBottom:10 }}>Connect pharmacies<br/>with <em style={{color:T.amber}}>great pharmacists</em></div>
          <div style={{ fontSize:15,color:T.dim,maxWidth:420,lineHeight:1.7,marginBottom:12 }}>Instant shift matching for locum pharmacists and pharmacy owners across Perth Metro, Pilbara, Kimberley and the Goldfields.</div>
          {!user && (
            <button onClick={()=>setShowAuth(true)} style={{ background:T.amber,color:"#000",border:"none",borderRadius:9,padding:"12px 28px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>
              Register as a Pharmacist →
            </button>
          )}
        </div>
        <div style={{ position:"absolute",top:32,right:32,textAlign:"center",background:"rgba(240,165,0,0.06)",border:`1px solid rgba(240,165,0,0.2)`,borderRadius:12,padding:"16px 20px" }}>
          <div style={{ fontFamily:"'Playfair Display',serif",fontSize:36,fontWeight:900,color:T.amber,lineHeight:1 }}>{liveCount}</div>
          <div style={{ fontSize:11,color:T.dim,marginTop:4,letterSpacing:0.5 }}>LIVE SHIFTS</div>
        </div>
      </div>

      <div style={{ display:"flex",gap:8,marginBottom:22,flexWrap:"wrap",alignItems:"center" }}>
        <span style={{ fontSize:12,color:T.dimmer,marginRight:4,fontWeight:600,letterSpacing:0.5 }}>REGION</span>
        {["All","Metro","Regional"].map(r=>(<button key={r} onClick={()=>setReg(r)} style={{ padding:"5px 14px",borderRadius:20,border:`1px solid ${regionFilter===r?T.amber:T.border}`,background:regionFilter===r?T.amberDim:"transparent",color:regionFilter===r?T.amberText:T.dim,fontSize:12,fontWeight:regionFilter===r?700:400,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>{r}</button>))}
        <span style={{ fontSize:12,color:T.dimmer,marginLeft:12,marginRight:4,fontWeight:600,letterSpacing:0.5 }}>TYPE</span>
        {["All","Emergency","Standard","Weekend"].map(t=>(<button key={t} onClick={()=>setType(t)} style={{ padding:"5px 14px",borderRadius:20,border:`1px solid ${typeFilter===t?T.amber:T.border}`,background:typeFilter===t?T.amberDim:"transparent",color:typeFilter===t?T.amberText:T.dim,fontSize:12,fontWeight:typeFilter===t?700:400,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>{t}</button>))}
      </div>

      <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(290px,1fr))",gap:14 }}>
        {filtered.length===0 ? (
          <div style={{ gridColumn:"1/-1",textAlign:"center",padding:"60px 20px",color:T.dim }}>
            <div style={{ fontSize:48,marginBottom:10,opacity:0.4 }}>💊</div>
            <div style={{ fontFamily:"'Playfair Display',serif",fontSize:22,color:T.white,marginBottom:8 }}>No shifts posted yet</div>
            {IS_IOS_APP ? (
              <div style={{ fontSize:14,lineHeight:1.7,maxWidth:380,margin:"0 auto",marginBottom:12 }}>There are no shifts matching your filters right now. Check back soon.</div>
            ) : (
              <>
                <div style={{ fontSize:14,lineHeight:1.7,maxWidth:380,margin:"0 auto",marginBottom:12 }}>ScriptShift WA is open for business. Be the first pharmacy owner to post a shift.</div>
                <button onClick={()=>navigate("/post")} style={{ background:T.amber,color:"#000",border:"none",borderRadius:9,padding:"12px 28px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>Post the First Shift →</button>
              </>
            )}
          </div>
        ) : filtered.map((s,i)=>(
          <ShiftCard key={s.id} shift={s} applied={applied.has(s.id)} onApply={handleApply} user={user} token={token} animDelay={i*0.06} onWithdraw={withdrawShift} onMarkFilled={markFilled} />
        ))}
      </div>
    </div>
  );
}

function ApplicationsRoute() {
  const { user, token, shifts, applied } = useApp();
  const navigate = useNavigate();
  return (
    <div style={{ maxWidth:980,margin:"0 auto",padding:"32px 20px 80px" }}>
      {user && shifts.some(s => s.owner_id === user.id)
        ? <OwnerApplicationsDashboard user={user} token={token} shifts={shifts} />
        : <ApplicationsView user={user} token={token} shifts={shifts} applied={applied} onBrowse={()=>navigate("/browse")} />
      }
    </div>
  );
}

function ProfileRoute() {
  const { user, token, handleSignOut, setShowAuth } = useApp();
  useEffect(()=>{ if(!user) setShowAuth(true); },[user]);
  if (!user) return <div style={{ maxWidth:980,margin:"0 auto",padding:"32px 20px 80px" }} />;
  return (
    <div style={{ maxWidth:980,margin:"0 auto",padding:"32px 20px 80px" }}>
      <ProfileView user={user} token={token} onSignOut={handleSignOut} />
    </div>
  );
}

// Shown instead of PostView inside the iOS app. No prices, no payment, no links
// or calls to action pointing to another way to pay.
function IOSPostingNotice() {
  const navigate = useNavigate();
  return (
    <div style={{ maxWidth:600,animation:"fadeUp 0.3s ease" }}>
      <div style={{ fontFamily:"'Playfair Display',serif",fontSize:28,color:T.white,marginBottom:6 }}>Post a Shift</div>
      <div style={{ background:T.bgCard,borderRadius:14,padding:28,border:`1px solid ${T.border}` }}>
        <div style={{ fontSize:14,color:T.dim,lineHeight:1.7,marginBottom:20 }}>
          Posting shifts isn't available in the iOS app. You can still browse live shifts, manage your applications and update your profile here.
        </div>
        <button onClick={()=>navigate("/browse")} style={{ background:T.amber,color:"#000",border:"none",borderRadius:9,padding:"12px 28px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Outfit',sans-serif" }}>Browse Shifts →</button>
      </div>
    </div>
  );
}

function PostRoute() {
  return (
    <div style={{ maxWidth:980,margin:"0 auto",padding:"32px 20px 80px" }}>
      {IS_IOS_APP ? <IOSPostingNotice /> : <PostView />}
    </div>
  );
}

function Home() {
  const s = {
    page:{ maxWidth:960,margin:"0 auto",padding:"80px 24px",textAlign:"center" },
    h1:{ fontFamily:"'Playfair Display',serif",fontSize:"2.5rem",fontWeight:900,marginBottom:10 },
    sub:{ fontSize:"1.1rem",color:T.dim,maxWidth:600,margin:"0 auto 32px",lineHeight:1.7 },
    group:{ display:"flex",gap:16,justifyContent:"center",flexWrap:"wrap" },
    cta:{ background:T.amber,color:"#000",padding:"14px 30px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem" },
    ctaAlt:{ background:"transparent",border:`2px solid ${T.amber}`,color:T.amber,padding:"12px 28px",borderRadius:9,fontWeight:700,textDecoration:"none",fontSize:"1rem" },
  };
  return (
    <div style={s.page}>
      <Helmet>
        <title>ScriptShift WA | Locum Pharmacist Shifts in Western Australia</title>
        <meta name="description" content="ScriptShift WA connects AHPRA-registered pharmacists with pharmacy owners across Western Australia." />
        <link rel="canonical" href="https://www.scriptshiftwa.com.au/" />
      </Helmet>
      <h1 style={s.h1}>Script<span style={{color:T.amber}}>Shift</span> Western Australia</h1>
      <p style={s.sub}>The real-time pharmacy shift marketplace connecting AHPRA-registered locum pharmacists with pharmacy owners across WA.</p>
      <div style={s.group}>
        <Link to="/for-pharmacists" style={s.cta}>I'm a Pharmacist</Link>
        {!IS_IOS_APP && <Link to="/for-pharmacy-owners" style={s.ctaAlt}>I'm a Pharmacy Owner</Link>}
        {!IS_IOS_APP && <Link to="/for-roster-managers" style={{...s.ctaAlt, borderColor:T.mint, color:T.mintText}}>I'm an HR Manager</Link>}
      </div>
    </div>
  );
}

// ============================================================================
// AppShell + default export
// ============================================================================
function AppShell() {
  const {
    showAuth, setShowAuth, handleAuthSuccess, applyTarget, setTarget,
    confirmApply, legalDoc, setLegalDoc, toast, confirmedEmail, setConfirmedEmail,
  } = useApp();

  return (
    <div style={{ fontFamily:"'Outfit',sans-serif",background:T.bg,minHeight:"100vh",color:T.white }}>
      <style>{FONTS}{`
        @keyframes fadeUp { from{opacity:0;transform:translateY(14px)} to{opacity:1;transform:translateY(0)} }
        @keyframes blink  { 0%,100%{opacity:1} 50%{opacity:0.25} }
        @keyframes slideIn{ from{opacity:0;transform:translateX(-50%) translateY(12px)} to{opacity:1;transform:translateX(-50%) translateY(0)} }
        body{margin:0} *{box-sizing:border-box}
        ::-webkit-scrollbar{width:6px} ::-webkit-scrollbar-track{background:${T.bg}} ::-webkit-scrollbar-thumb{background:${T.border};border-radius:3px}
        input[type=date]::-webkit-calendar-picker-indicator,input[type=time]::-webkit-calendar-picker-indicator{filter:invert(0.5)}
        select option{background:${T.bgCard};color:${T.white}}
        @media (max-width: 560px) {
          .ss-header { padding:0 14px !important; }
          .ss-header-tag { display:none !important; }
          .ss-header-live { display:none !important; }
        }
      `}</style>

      <Header />
      <NavBar />

      <main>
        {confirmedEmail && (
          <div style={{ maxWidth:980,margin:"24px auto 0",padding:"0 20px" }}>
            <div style={{ background:"rgba(0,229,176,0.08)",border:`1px solid ${T.mint}`,borderRadius:12,padding:"16px 20px",marginBottom:12,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
              <div>
                <div style={{ fontSize:14,fontWeight:700,color:T.mintText,marginBottom:4 }}>📧 Check your email</div>
                <div style={{ fontSize:13,color:T.dim }}>We've sent a confirmation link to your inbox. Click it to activate your account — <strong style={{color:T.white}}>this page will automatically sign you in</strong> within a few seconds of confirming. Keep this tab open.</div>
              </div>
              <button onClick={()=>setConfirmedEmail(false)} style={{ background:"none",border:"none",color:T.dim,cursor:"pointer",fontSize:18 }}>✕</button>
            </div>
          </div>
        )}

        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/for-pharmacists" element={<ForPharmacists />} />
          <Route path="/for-pharmacy-owners" element={<ForPharmacyOwners />} />
          <Route path="/for-roster-managers" element={<ForRosterManagers />} />
          <Route path="/blog/how-to-find-locum-pharmacist-work-in-wa" element={<BlogLocumGuide />} />
          <Route path="/browse" element={<BrowseRoute />} />
          <Route path="/post" element={<PostRoute />} />
          <Route path="/applications" element={<ApplicationsRoute />} />
          <Route path="/profile" element={<ProfileRoute />} />
        </Routes>
      </main>

      {showAuth && <AuthModal onClose={()=>setShowAuth(false)} onSuccess={handleAuthSuccess} />}
      {applyTarget && <ApplyModal shift={applyTarget} onClose={()=>setTarget(null)} onConfirm={confirmApply} />}
      {legalDoc && <LegalModal doc={legalDoc} onClose={()=>setLegalDoc(null)} />}

      {toast && (
        <div style={{ position:"fixed",bottom:28,left:"50%",transform:"translateX(-50%)",background:T.bgCard,border:`1px solid ${T.mint}`,borderRadius:10,padding:"12px 22px",fontSize:13,fontWeight:600,color:T.mintText,zIndex:400,boxShadow:`0 8px 32px rgba(0,0,0,0.4)`,whiteSpace:"nowrap",animation:"slideIn 0.3s ease" }}>
          ✓ {toast}
        </div>
      )}

      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <HelmetProvider>
      <BrowserRouter>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </BrowserRouter>
    </HelmetProvider>
  );
}
