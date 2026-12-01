import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Bot,
  Braces,
  Check,
  ChevronRight,
  Code2,
  Command,
  Github,
  LogIn,
  Radio,
  Sparkles,
  Users,
  Zap,
  LayoutDashboard
} from "lucide-react";
import { getApiHealth } from "../services/api";
import { socket } from "../services/socket";
import { useAuth } from "../context/AuthContext";

type HealthState = "checking" | "online" | "offline";

const roadmap = [
  { label: "Context-aware AI assistant", detail: "Understand the shared codebase and help the whole team.", icon: Bot },
  { label: "Intelligent code review", detail: "Combine static analysis with AI explanations.", icon: Check },
  { label: "AI debugging", detail: "Trace runtime failures back to likely root causes.", icon: Zap },
  { label: "Collaboration analytics", detail: "Understand meaningful contributions and team activity.", icon: Users },
  { label: "Intelligent test generation", detail: "Generate edge cases and validate them in a sandbox.", icon: Braces },
  { label: "Session memory", detail: "Recall decisions and compare project versions.", icon: Sparkles }
];

export const LandingPage: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const [health, setHealth] = useState<HealthState>("checking");
  const [socketState, setSocketState] = useState("disconnected");

  useEffect(() => {
    getApiHealth()
      .then(() => setHealth("online"))
      .catch(() => setHealth("offline"));

    const onConnect = () => setSocketState("connected");
    const onDisconnect = () => setSocketState("disconnected");
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.connect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.disconnect();
    };
  }, []);

  return (
    <main className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <nav className="topbar">
        <Link className="brand" to="/">
          <span className="brand-mark"><Code2 size={20} /></span>
          <span>code<span className="brand-accent">collaborator</span><span className="brand-x"> X</span></span>
        </Link>
        <div className="nav-center">
          <span className="nav-pill"><span className="live-dot" /> REAL-TIME WORKSPACE</span>
        </div>
        <div className="nav-actions">
          <a className="nav-link" href="#roadmap">Platform</a>
          <a className="nav-link" href="https://github.com" target="_blank" rel="noreferrer">
            <Github size={16} /> GitHub
          </a>

          {isAuthenticated ? (
            <Link to="/dashboard" className="button button-primary">
              <LayoutDashboard size={14} /> Dashboard ({user?.displayName})
            </Link>
          ) : (
            <div style={{ display: "flex", gap: "8px" }}>
              <Link to="/guest" className="button button-ghost">
                Guest Entry
              </Link>
              <Link to="/login" className="button button-primary">
                Sign in <LogIn size={14} />
              </Link>
            </div>
          )}
        </div>
      </nav>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><Sparkles size={14} /> THE COLLABORATIVE IDE, REIMAGINED</div>
          <h1>Build better code.<br /><span>Better, together.</span></h1>
          <p className="hero-description">
            A shared development workspace where teams think, write, debug and ship code together — with intelligent tools built into the workflow.
          </p>
          <div className="hero-actions">
            {isAuthenticated ? (
              <Link to="/dashboard" className="button button-primary">
                Open Workspace Dashboard <ArrowRight size={17} />
              </Link>
            ) : (
              <>
                <Link to="/register" className="button button-primary">
                  Get Started Free <ArrowRight size={17} />
                </Link>
                <Link to="/guest" className="button button-secondary">
                  Join as Guest <ChevronRight size={16} />
                </Link>
              </>
            )}
          </div>
          <div className="hero-proof">
            <div className="proof-item"><Radio size={15} /><span>Live collaboration</span></div>
            <div className="proof-item"><Users size={15} /><span>Argon2id & JWT Auth</span></div>
            <div className="proof-item"><Bot size={15} /><span>AI-ready architecture</span></div>
          </div>
        </div>

        <div className="editor-preview">
          <div className="window-top">
            <div className="window-controls"><i /><i /><i /></div>
            <div className="window-file"><span className="file-dot" /> collaborative-session.ts</div>
            <div className="window-status"><span className="live-dot" /> LIVE</div>
          </div>
          <div className="editor-body">
            <aside className="mini-activity">
              <div className="activity-icon active"><Code2 size={17} /></div>
              <div className="activity-icon"><Users size={17} /></div>
              <div className="activity-icon"><Command size={17} /></div>
            </aside>
            <div className="mini-explorer">
              <span className="explorer-label">EXPLORER</span>
              <div className="tree-row"><ChevronRight size={12} /> src</div>
              <div className="tree-row selected"><span className="ts-icon">TS</span> collab.ts</div>
              <div className="tree-row"><span className="ts-icon muted">TS</span> events.ts</div>
              <div className="tree-row"><span className="ts-icon muted">TS</span> types.ts</div>
            </div>
            <div className="code-preview">
              <div className="code-tab">collab.ts <span>×</span></div>
              <div className="code-lines">
                <div><em>01</em><span className="token-purple">import</span> {"{ "} <span className="token-blue">createRoom</span> {" }"} <span className="token-purple">from</span> <span className="token-green">"./workspace"</span>;</div>
                <div><em>02</em></div>
                <div><em>03</em><span className="token-purple">const</span> room = <span className="token-yellow">await</span> <span className="token-blue">createRoom</span>({"{"}</div>
                <div><em>04</em>  name: <span className="token-green">"design-session"</span>,</div>
                <div><em>05</em>  collaboration: <span className="token-orange">true</span>,</div>
                <div><em>06</em>  intelligence: <span className="token-green">"team-aware"</span></div>
                <div><em>07</em>{"});"}</div>
                <div><em>08</em></div>
                <div><em>09</em><span className="token-comment">// Great ideas happen together.</span></div>
                <div className="cursor-line"><em>10</em><span className="token-purple">export default</span> room;<span className="remote-cursor" /><span className="cursor-tag">Alex</span></div>
              </div>
              <div className="collab-float">
                <span className="avatar avatar-violet">A</span>
                <span className="avatar avatar-blue">J</span>
                <span className="avatar avatar-green">M</span>
                <span className="collab-label">3 collaborating</span>
              </div>
            </div>
          </div>
          <div className="window-footer">
            <span>TypeScript</span>
            <span>UTF-8</span>
            <span>Ln 10, Col 21</span>
            <span className="footer-right"><span className="live-dot" /> Synced</span>
          </div>
        </div>
      </section>

      <section className="status-strip">
        <div className="status-heading">DEVELOPMENT ENVIRONMENT</div>
        <div className="status-items">
          <span className={`status-chip ${health}`}><i /> API {health}</span>
          <span className={`status-chip ${socketState}`}><i /> Realtime {socketState}</span>
          <span className="status-chip online"><i /> Authentication Milestone 2</span>
        </div>
      </section>

      <section className="section" id="architecture">
        <div className="section-heading">
          <div className="eyebrow">ONE WORKSPACE. SIX INTELLIGENT LAYERS.</div>
          <h2>More than a shared editor.</h2>
          <p>The core workspace comes first. Each intelligence layer will be added, tested and integrated independently.</p>
        </div>
        <div className="feature-grid" id="roadmap">
          {roadmap.map((item, index) => {
            const Icon = item.icon;
            return (
              <article className="feature-card" key={item.label}>
                <div className="feature-card-top">
                  <span className="feature-icon"><Icon size={19} /></span>
                  <span className="feature-number">0{index + 1}</span>
                </div>
                <h3>{item.label}</h3>
                <p>{item.detail}</p>
                <span className="feature-state">PLANNED <span>·</span> ROADMAP</span>
              </article>
            );
          })}
        </div>
      </section>

      <footer className="footer">
        <Link className="brand" to="/">
          <span className="brand-mark"><Code2 size={17} /></span>
          <span>code<span className="brand-accent">collaborator</span><span className="brand-x"> X</span></span>
        </Link>
        <span>Built for teams who build things.</span>
        <span className="footer-version">MILESTONE 2 VERIFIED</span>
      </footer>
    </main>
  );
};
