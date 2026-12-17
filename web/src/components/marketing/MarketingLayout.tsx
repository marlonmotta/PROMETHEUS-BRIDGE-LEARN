import { Link, Outlet, useLocation } from "react-router-dom";
import { useState, useEffect } from "react";
import Icon from "@pbl/shared/components/Icon";
import { applyTheme, resolveTheme, type ThemeMode } from "@pbl/shared/constants";

const NAV_LINKS = [
  { to: "/", label: "Home" },
  { to: "/sobre", label: "Sobre" },
];

function readInitialTheme(): "dark" | "light" {
  try {
    const raw = localStorage.getItem("pbl_settings");
    const parsed = raw ? JSON.parse(raw) : {};
    return resolveTheme(parsed.theme as ThemeMode | undefined);
  } catch {
    return "dark";
  }
}

function persistTheme(next: "dark" | "light") {
  applyTheme(next);
  try {
    const raw = localStorage.getItem("pbl_settings");
    const parsed = raw ? JSON.parse(raw) : {};
    localStorage.setItem("pbl_settings", JSON.stringify({ ...parsed, theme: next }));
  } catch {
    // ignore storage failures
  }
}

function Header() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(readInitialTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    persistTheme(next);
  }

  return (
    <header className="fixed top-0 left-0 right-0 z-50 h-16 border-b border-border bg-bg">
      <div className="mx-auto max-w-6xl h-full flex items-center justify-between px-4 sm:px-6 gap-4">
        {/* Logo */}
        <Link to="/" className="flex items-center gap-2.5 group min-w-0">
          <img
            src="/app-icon.png"
            alt="PBL"
            className="w-8 h-8 rounded-full shrink-0"
          />
          <div className="flex flex-col leading-tight min-w-0">
            <span className="text-sm font-semibold text-txt tracking-[-0.01em] group-hover:text-accent transition-colors">
              PBL
            </span>
            <span className="text-[10px] text-txt-3 tracking-[0.06em] truncate">
              PROMETHEUS · BRIDGE · LEARN
            </span>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-1"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              aria-current={location.pathname === link.to ? "page" : undefined}
              className={`px-3.5 py-2 rounded-sm text-[13px] font-medium transition-colors ${
                location.pathname === link.to
                  ? "text-accent bg-bg-3"
                  : "text-txt-2 hover:text-txt hover:bg-bg-3/70"
              }`}
            >
              {link.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"
            }
            title={
              theme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"
            }
            className="ml-1 w-9 h-9 rounded-sm border border-border bg-bg-2 text-txt-2 hover:text-txt hover:border-border-strong flex items-center justify-center transition-colors"
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
          </button>
          <Link
            to="/app"
            className="pbl-btn-primary ml-2 h-9 px-4 text-[13px]"
          >
            <span>Acessar App</span>
            <Icon name="arrow-right" size={14} />
          </Link>
        </nav>

        {/* Mobile controls */}
        <div className="md:hidden flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"
            }
            className="w-10 h-10 rounded-sm border border-border bg-bg-2 text-txt-2 hover:text-txt flex items-center justify-center transition-colors"
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls="marketing-mobile-nav"
            className="w-10 h-10 rounded-sm border border-border bg-bg-2 text-txt-2 hover:text-txt flex items-center justify-center transition-colors"
          >
            <Icon name={menuOpen ? "x" : "menu"} size={18} />
          </button>
        </div>
      </div>

      {/* Mobile Nav */}
      {menuOpen && (
        <nav
          id="marketing-mobile-nav"
          aria-label="Menu móvel"
          className="md:hidden border-b border-border bg-bg-2 px-4 sm:px-6 py-4 flex flex-col gap-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.3)]"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              onClick={() => setMenuOpen(false)}
              aria-current={location.pathname === link.to ? "page" : undefined}
              className={`px-3.5 py-2.5 rounded-sm text-sm font-medium transition-colors ${
                location.pathname === link.to
                  ? "text-accent bg-bg-3"
                  : "text-txt-2 hover:text-txt hover:bg-bg-3/70"
              }`}
            >
              {link.label}
            </Link>
          ))}
          <Link
            to="/app"
            onClick={() => setMenuOpen(false)}
            className="pbl-btn-primary mt-2 h-11 px-4 text-sm"
          >
            <span>Acessar App</span>
            <Icon name="arrow-right" size={14} />
          </Link>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border bg-bg-2">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          {/* Logo */}
          <div className="flex items-center gap-2.5">
            <img
              src="/app-icon.png"
              alt="PBL"
              className="w-7 h-7 rounded-full"
            />
            <span className="text-[13px] font-semibold text-txt-2 tracking-[0.04em]">
              PROMETHEUS · BRIDGE · LEARN
            </span>
          </div>

          {/* Links */}
          <div className="flex items-center gap-6 text-[13px] text-txt-2">
            <a
              href="https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-txt transition-colors"
            >
              GitHub
            </a>
            <Link to="/sobre" className="hover:text-txt transition-colors">
              Sobre
            </Link>
            <Link to="/app" className="hover:text-txt transition-colors">
              Web App
            </Link>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-border text-center text-xs text-txt-3">
          © {new Date().getFullYear()} PBL · PROMETHEUS · BRIDGE · LEARN. Open
          Source sob licença MIT.
        </div>
      </div>
    </footer>
  );
}

function ScrollToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function onScroll() {
      setVisible(window.scrollY > 300);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Voltar ao topo"
      className={`fixed bottom-6 right-6 z-50 w-10 h-10 rounded-full bg-accent text-accent-ink flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.3)] hover:bg-accent-2 transition-all duration-200 cursor-pointer ${
        visible
          ? "opacity-100 translate-y-0"
          : "opacity-0 translate-y-4 pointer-events-none"
      }`}
    >
      <Icon name="arrow-up" size={17} />
    </button>
  );
}

export default function MarketingLayout() {
  return (
    <div className="min-h-screen flex flex-col bg-bg text-txt">
      <a href="#main-content" className="pbl-skip-link">
        Pular para o conteúdo principal
      </a>
      <Header />
      <main id="main-content" tabIndex={-1} className="flex-1 pt-16 outline-none">
        <Outlet />
      </main>
      <Footer />
      <ScrollToTop />
    </div>
  );
}
