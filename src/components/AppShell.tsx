"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bell,
  ChevronRight,
  FileSpreadsheet,
  History,
  LogOut,
  LucideMessagesCircle,
  Mail,
  Menu,
  Moon,
  OctagonAlert,
  Plus,
  SlidersHorizontal,
  Smartphone,
  Sun,
  X,
} from "lucide-react";

interface UserInfo {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface AlertItem {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

interface NavGroup {
  section: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    section: "Workspace",
    items: [
      {
        href: "/dashboard",
        label: "WhatsApp Sender",
        icon: LucideMessagesCircle,
      },
      {
        href: "/dashboard/email",
        label: "Email Sender",
        icon: Mail,
      },
      {
        href: "/dashboard/sessions",
        label: "WAHA Numbers",
        icon: Smartphone,
      },
    ],
  },
  {
    section: "Safety & Logs",
    items: [
      {
        href: "/dashboard/health",
        label: "Safety & Health",
        icon: Activity,
      },
      {
        href: "/dashboard/history",
        label: "Campaign History",
        icon: History,
      },
      {
        href: "/dashboard/contacts",
        label: "CSV & Contacts",
        icon: FileSpreadsheet,
      },
    ],
  },
  {
    section: "System",
    items: [
      {
        href: "/dashboard/settings",
        label: "VPS Settings",
        icon: SlidersHorizontal,
      },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [wahaOnline, setWahaOnline] = useState<boolean | null>(null);
  const [workingSessions, setWorkingSessions] = useState<number>(0);
  const [isDark, setIsDark] = useState(true);

  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [runningCount, setRunningCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [killing, setKilling] = useState(false);
  const [killBanner, setKillBanner] = useState<string | null>(null);

  useEffect(() => {
    const saved =
      typeof window !== "undefined" ? localStorage.getItem("waha-theme") : null;
    const shouldBeDark = saved !== "light";
    document.documentElement.classList.toggle("dark", shouldBeDark);
    const timer = setTimeout(() => setIsDark(shouldBeDark), 0);
    return () => clearTimeout(timer);
  }, []);

  function toggleTheme() {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("waha-theme", next ? "dark" : "light");
  }

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications");
      if (res.ok) {
        const data = await res.json();
        setAlerts(data.alerts || []);
        setUnreadCount(data.unreadCount || 0);
        setRunningCount(data.runningCount || 0);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function loadShellData() {
      try {
        const tz =
          typeof Intl !== "undefined"
            ? Intl.DateTimeFormat().resolvedOptions().timeZone
            : "";
        const [meRes, sessRes, notifRes] = await Promise.all([
          fetch("/api/auth/me"),
          fetch(`/api/waha/sessions${tz ? `?tz=${encodeURIComponent(tz)}` : ""}`),
          fetch("/api/notifications"),
        ]);
        if (!active) return;
        if (meRes.ok) {
          const meData = await meRes.json();
          setUser(meData.user ?? null);
        }
        if (sessRes.ok) {
          const sessData = await sessRes.json();
          const list = Array.isArray(sessData.sessions)
            ? sessData.sessions
            : [];
          setWahaOnline(true);
          setWorkingSessions(
            list.filter(
              (s: { status?: string }) => s.status === "WORKING"
            ).length
          );
        } else {
          setWahaOnline(false);
        }
        if (notifRes.ok) {
          const notifData = await notifRes.json();
          setAlerts(notifData.alerts || []);
          setUnreadCount(notifData.unreadCount || 0);
          setRunningCount(notifData.runningCount || 0);
        }
      } catch {
        if (active) setWahaOnline(false);
      }
    }
    void loadShellData();
    const timer = setInterval(loadNotifications, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pathname, loadNotifications]);

  async function handleKillSwitch() {
    if (killing) return;
    setKilling(true);
    setKillBanner(null);
    try {
      const res = await fetch("/api/campaigns/kill-switch", {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        setRunningCount(0);
        setKillBanner(data.message || "All sending paused.");
        setTimeout(() => setKillBanner(null), 5000);
      }
    } finally {
      setKilling(false);
    }
  }

  async function markAllRead() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    setUnreadCount(0);
    setAlerts((prev) => prev.map((a) => ({ ...a, isRead: true })));
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  function isActive(href: string) {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname.startsWith(href);
  }

  const currentNav =
    ALL_NAV_ITEMS.find((item) => isActive(item.href)) || ALL_NAV_ITEMS[0];

  const initials = (user?.name || "WA")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  function renderNavLinks(onNavigate?: () => void) {
    return (
      <div className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
        {NAV_GROUPS.map((group) => (
          <div key={group.section}>
            <p className="mb-1 px-2.5 text-[10px] font-bold uppercase tracking-widest text-neutral-400 dark:text-neutral-500">
              {group.section}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                const showSessionBadge = item.href === "/dashboard/sessions";
                const showAlertBadge =
                  item.href === "/dashboard/health" && unreadCount > 0;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      active
                        ? "bg-[#0dbd7f] font-semibold text-neutral-950"
                        : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-[#222222] dark:hover:text-neutral-100"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active
                          ? "text-neutral-950"
                          : "text-neutral-400 group-hover:text-neutral-700 dark:text-neutral-500 dark:group-hover:text-[#0dbd7f]"
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {showSessionBadge && wahaOnline && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active
                            ? "bg-neutral-950/15 text-neutral-950"
                            : "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                        }`}
                      >
                        {workingSessions}
                      </span>
                    )}
                    {showAlertBadge && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active
                            ? "bg-neutral-950/20 text-neutral-950"
                            : "bg-amber-500/20 text-amber-600 dark:text-amber-300"
                        }`}
                      >
                        {unreadCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-neutral-50 text-neutral-900 dark:bg-[#111111] dark:text-neutral-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-neutral-200 bg-white dark:border-[#242424] dark:bg-[#161616] lg:flex">
        <Link
          href="/dashboard"
          className="flex h-14 items-center gap-2.5 border-b border-neutral-200 px-4 dark:border-[#242424]"
        >
          <Image
            src="/logo.png"
            alt="Arinova WA"
            width={32}
            height={32}
            unoptimized
            className="h-8 w-8 shrink-0 rounded-lg object-cover"
          />
          <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5">
            <p className="truncate text-sm font-bold tracking-tight text-neutral-900 dark:text-white">
              Arinova WA
            </p>
            <span className="rounded bg-[#0dbd7f]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#0dbd7f]">
              SAFE
            </span>
          </div>
        </Link>

        {renderNavLinks()}

        {/* Sidebar Footer */}
        <div className="space-y-2 border-t border-neutral-200 p-3 dark:border-[#242424]">
          <button
            type="button"
            onClick={handleKillSwitch}
            disabled={killing}
            className={`flex w-full items-center justify-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
              runningCount > 0
                ? "border-rose-500 bg-rose-600 text-white hover:bg-rose-500"
                : "border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
            }`}
          >
            <OctagonAlert className="h-4 w-4" />
            {killing
              ? "Stopping All..."
              : runningCount > 0
                ? `Kill Switch (${runningCount} Active)`
                : "Kill Switch (Pause All)"}
          </button>

          <Link
            href="/dashboard/sessions"
            className="flex items-center justify-between rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-2 text-xs transition hover:border-[#0dbd7f]/50 dark:border-[#262626] dark:bg-[#111111] dark:hover:border-[#0dbd7f]/50"
          >
            <span className="flex items-center gap-2 font-medium text-neutral-700 dark:text-neutral-300">
              <span
                className={`h-2 w-2 rounded-full ${
                  wahaOnline === true
                    ? "bg-[#0dbd7f]"
                    : wahaOnline === false
                      ? "bg-rose-500"
                      : "bg-neutral-400"
                }`}
              />
              WAHA API
            </span>
            <span className="font-bold text-neutral-900 dark:text-white">
              {wahaOnline === true
                ? `${workingSessions} Active`
                : wahaOnline === false
                  ? "Offline"
                  : "..."}
            </span>
          </Link>

          <div className="flex items-center gap-2.5 rounded-lg border border-neutral-200 bg-neutral-50/70 p-2 dark:border-[#262626] dark:bg-[#111111]">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0dbd7f] text-xs font-bold text-neutral-950">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                {user?.name || "Workspace Admin"}
              </p>
              <p className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                {user?.email || "JWT Session"}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              className="rounded-md p-1.5 text-neutral-400 transition hover:bg-rose-500/10 hover:text-rose-500"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-neutral-200 bg-white shadow-2xl dark:border-[#242424] dark:bg-[#161616]">
            <div className="flex h-14 items-center justify-between border-b border-neutral-200 px-4 dark:border-[#242424]">
              <div className="flex items-center gap-2.5">
                <Image
                  src="/logo.png"
                  alt="Arinova WA"
                  width={32}
                  height={32}
                  unoptimized
                  className="h-8 w-8 shrink-0 rounded-lg object-cover"
                />
                <span className="text-sm font-bold text-neutral-900 dark:text-white">
                  Arinova WA
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-[#222222] dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {renderNavLinks(() => setMobileOpen(false))}

            <div className="space-y-2 border-t border-neutral-200 p-3 dark:border-[#242424]">
              <button
                type="button"
                onClick={() => {
                  void handleKillSwitch();
                  setMobileOpen(false);
                }}
                disabled={killing}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-500 bg-rose-600 px-3 py-2 text-xs font-bold text-white"
              >
                <OctagonAlert className="h-4 w-4" />
                Kill Switch ({runningCount} Active)
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-neutral-200 bg-white/90 px-4 backdrop-blur-md dark:border-[#242424] dark:bg-[#111111]/90 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-100 dark:border-[#2a2a2a] dark:text-neutral-300 dark:hover:bg-[#1e1e1e] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-400 dark:text-neutral-500">
                <span>Dashboard</span>
                <ChevronRight className="h-3 w-3" />
                <span className="font-medium text-[#0dbd7f]">
                  {currentNav.label}
                </span>
              </div>
              <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                {currentNav.label}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleKillSwitch}
              disabled={killing}
              title="Emergency Kill Switch: pause all active campaigns across all sessions"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                runningCount > 0
                  ? "border-rose-500 bg-rose-600 text-white hover:bg-rose-500"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
              }`}
            >
              <OctagonAlert className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {runningCount > 0 ? `Kill Switch (${runningCount})` : "Kill Switch"}
              </span>
            </button>

            {pathname !== "/dashboard" && (
              <Link
                href="/dashboard"
                className="hidden items-center gap-1.5 rounded-lg bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 transition hover:bg-[#0aa870] sm:inline-flex"
              >
                <Plus className="h-3.5 w-3.5" />
                New Campaign
              </Link>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                title="Replies & Safety Alerts"
                className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-600 transition hover:border-[#0dbd7f]/60 hover:text-[#0dbd7f] dark:border-[#2a2a2a] dark:bg-[#181818] dark:text-neutral-300"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-neutral-200 bg-white p-3 shadow-2xl dark:border-[#2a2a2a] dark:bg-[#181818]">
                  <div className="mb-2 flex items-center justify-between border-b border-neutral-100 pb-2 dark:border-[#242424]">
                    <span className="text-xs font-bold text-neutral-900 dark:text-white">
                      Replies &amp; Safety Alerts
                    </span>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="text-[11px] font-semibold text-[#0dbd7f] hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {alerts.length === 0 ? (
                      <p className="py-4 text-center text-xs text-neutral-500">
                        No alerts or replies yet.
                      </p>
                    ) : (
                      alerts.slice(0, 10).map((a) => (
                        <div
                          key={a.id}
                          className={`rounded-xl border p-2 text-xs ${
                            a.isRead
                              ? "border-neutral-100 bg-neutral-50/50 dark:border-[#242424] dark:bg-[#111111]"
                              : "border-[#0dbd7f]/35 bg-[#0dbd7f]/5"
                          }`}
                        >
                          <p className="font-bold text-neutral-900 dark:text-white">
                            {a.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-300">
                            {a.message}
                          </p>
                          <p className="mt-1 text-[10px] text-neutral-400">
                            {new Date(a.createdAt).toLocaleString()}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                  <Link
                    href="/dashboard/health"
                    onClick={() => setNotifOpen(false)}
                    className="mt-2 block rounded-xl bg-[#0dbd7f]/15 py-1.5 text-center text-xs font-bold text-[#0dbd7f] hover:bg-[#0dbd7f]/25"
                  >
                    Open Safety &amp; Replies Dashboard
                  </Link>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-600 transition hover:border-[#0dbd7f]/60 hover:text-[#0dbd7f] dark:border-[#2a2a2a] dark:bg-[#181818] dark:text-neutral-300 dark:hover:border-[#0dbd7f]/60 dark:hover:text-[#0dbd7f]"
            >
              {isDark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <Link
              href="/dashboard/sessions"
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                wahaOnline === true
                  ? "border-[#0dbd7f]/35 bg-[#0dbd7f]/10 text-[#0dbd7f] hover:bg-[#0dbd7f]/20"
                  : wahaOnline === false
                    ? "border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                    : "border-neutral-200 bg-neutral-100 text-neutral-600 dark:border-[#2a2a2a] dark:bg-[#181818] dark:text-neutral-400"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  wahaOnline === true
                    ? "bg-[#0dbd7f]"
                    : wahaOnline === false
                      ? "bg-rose-500"
                      : "bg-neutral-400"
                }`}
              />
              <span className="hidden sm:inline">
                {wahaOnline === true
                  ? `WAHA Connected (${workingSessions})`
                  : wahaOnline === false
                    ? "WAHA Unreachable"
                    : "Checking WAHA..."}
              </span>
              <span className="sm:hidden">
                {wahaOnline === true
                  ? `${workingSessions} Active`
                  : wahaOnline === false
                    ? "Offline"
                    : "..."}
              </span>
            </Link>
          </div>
        </header>

        {killBanner && (
          <div className="border-b border-rose-500/30 bg-rose-500/15 px-4 py-2 text-center text-xs font-bold text-rose-700 dark:text-rose-200">
            {killBanner}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
