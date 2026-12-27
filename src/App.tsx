import { useEffect, useState } from "react";
import {
  BarChart3,
  Bot,
  Database,
  Download,
  FileText,
  HelpCircle,
  LayoutDashboard,
  Menu,
  Sliders,
  Store,
  TrendingUp,
  TriangleAlert,
  X,
} from "lucide-react";
import { AnalyticsBundle, NavTab } from "./types";
import OverviewView from "./components/OverviewView";
import AdsTeamView from "./components/AdsTeamView";
import RestaurantView from "./components/RestaurantView";
import IncrementalityView from "./components/IncrementalityView";
import RootCauseView from "./components/RootCauseView";
import QuestionsView from "./components/QuestionsView";
import AiAnalystView from "./components/AiAnalystView";
import BonusView from "./components/BonusView";
import ModelsView from "./components/ModelsView";
import ReadoutView from "./components/ReadoutView";

const NAV_ITEMS: Array<{ id: NavTab; label: string; group: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", group: "Decision", icon: LayoutDashboard },
  { id: "incrementality", label: "Incrementality", group: "Decision", icon: TrendingUp },
  { id: "rootcause", label: "Week-21 Cause", group: "Decision", icon: TriangleAlert },
  { id: "ads", label: "Ads Team", group: "Dashboards", icon: BarChart3 },
  { id: "restaurant", label: "Restaurant View", group: "Dashboards", icon: Store },
  { id: "questions", label: "15 Questions", group: "Deliverables", icon: HelpCircle },
  { id: "analyst", label: "AI Analyst", group: "Deliverables", icon: Bot },
  { id: "bonus", label: "Optimiser & Forecast", group: "Deliverables", icon: Sliders },
  { id: "models", label: "Models & YAML", group: "Foundation", icon: Database },
  { id: "readout", label: "CFO Memo (PDF)", group: "Foundation", icon: FileText },
];

export default function App() {
  const [tab, setTab] = useState<NavTab>("overview");
  const [data, setData] = useState<AnalyticsBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading analytics`);
        return res.json();
      })
      .then((json: AnalyticsBundle) => setData(json))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load data"));
  }, []);

  const currentNav = NAV_ITEMS.find((n) => n.id === tab)!;

  const navigate = (next: NavTab) => {
    setTab(next);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 flex">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden no-print"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Left sidebar */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-40 h-screen w-60 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="px-5 py-5 border-b border-slate-100 flex items-center justify-between">
          <button onClick={() => navigate("overview")} className="text-left cursor-pointer">
            <span className="font-display font-bold text-lg tracking-tight text-slate-900 whitespace-nowrap">
              Tomato <span className="text-[#DC2626]">Ads</span>
            </span>
          </button>
          <button
            className="lg:hidden p-1 text-slate-500 cursor-pointer"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {["Decision", "Dashboards", "Deliverables", "Foundation"].map((group) => (
            <div key={group}>
              <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
                {group}
              </div>
              <div className="space-y-0.5">
                {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => navigate(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? "bg-slate-900 text-white font-medium"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-5 py-4 border-t border-slate-100 text-[11px] text-slate-500 space-y-2.5">
          <div>
            <div className="font-medium text-slate-700">tomato_ads_v1</div>
            <div className="font-mono tabular-nums">1.65M rows · 9 cities · 26 wks</div>
          </div>
          <a
            href="/api/export/project.zip"
            download="tomato-ads-project.zip"
            className="inline-flex items-center gap-1.5 w-full justify-center px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            Download Project ZIP
          </a>
        </div>
      </aside>

      {/* Main viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar (clean breadcrumb + 1-2 primary actions) */}
        <header className="no-print sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-5 lg:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">Boost Audit</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-medium text-slate-900 truncate">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => navigate("analyst")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === "analyst"
                  ? "bg-[#DC2626] text-white"
                  : "bg-slate-900 text-white hover:bg-slate-800"
              }`}
            >
              Ask AI Analyst
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1320px] mx-auto px-5 lg:px-8 py-6 lg:py-8">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-5 text-sm">
              Failed to load analytics data: {error}
            </div>
          )}

          {!data && !error && (
            <div className="space-y-4">
              <div className="h-36 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                ))}
              </div>
            </div>
          )}

          {data && (
            <>
              {tab === "overview" && <OverviewView data={data} onNavigate={navigate} />}
              {tab === "ads" && <AdsTeamView data={data} />}
              {tab === "restaurant" && <RestaurantView data={data} />}
              {tab === "incrementality" && <IncrementalityView data={data} />}
              {tab === "rootcause" && <RootCauseView data={data} />}
              {tab === "questions" && <QuestionsView data={data} />}
              {tab === "analyst" && <AiAnalystView />}
              {tab === "bonus" && <BonusView data={data} />}
              {tab === "models" && <ModelsView data={data} />}
              {tab === "readout" && <ReadoutView data={data} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
