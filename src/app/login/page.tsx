"use client";

import Image from "next/image";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next");
  const nextPath = rawNext && rawNext !== "/" ? rawNext : "/dashboard";

  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "login" ? { email, password } : { name, email, password }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed.");
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-[#262626] bg-[#181818] p-8 shadow-2xl">
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Image
            src="/logo.png"
            alt="Arinova WA"
            width={40}
            height={40}
            unoptimized
            className="h-10 w-10 shrink-0 rounded-xl object-cover"
          />
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white">
              Arinova WA
            </h1>
            <p className="text-xs text-neutral-400">
              WhatsApp &amp; Email Automation
            </p>
          </div>
        </div>
        <span className="rounded-full border border-[#0dbd7f]/30 bg-[#0dbd7f]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#0dbd7f]">
          VPS Ready
        </span>
      </div>

      <div className="mb-6 flex rounded-xl border border-[#262626] bg-[#111111] p-1">
        <button
          type="button"
          onClick={() => {
            setMode("login");
            setError(null);
          }}
          className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
            mode === "login"
              ? "bg-[#0dbd7f] text-neutral-950"
              : "text-neutral-400 hover:text-neutral-200"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("register");
            setError(null);
          }}
          className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
            mode === "register"
              ? "bg-[#0dbd7f] text-neutral-950"
              : "text-neutral-400 hover:text-neutral-200"
          }`}
        >
          Create Account
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-300">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === "register" && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-neutral-400">
              Full Name
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Workspace Admin"
                className="w-full rounded-xl border border-[#2e2e2e] bg-[#111111] py-2.5 pl-9 pr-3 text-sm text-neutral-100 placeholder:text-neutral-500 focus:border-[#0dbd7f] focus:outline-none focus:ring-2 focus:ring-[#0dbd7f]/25"
              />
            </div>
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-neutral-400">
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              className="w-full rounded-xl border border-[#2e2e2e] bg-[#111111] py-2.5 pl-9 pr-3 text-sm text-neutral-100 placeholder:text-neutral-500 focus:border-[#0dbd7f] focus:outline-none focus:ring-2 focus:ring-[#0dbd7f]/25"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-neutral-400">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
            <input
              type={showPassword ? "text" : "password"}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full rounded-xl border border-[#2e2e2e] bg-[#111111] py-2.5 pl-9 pr-10 text-sm text-neutral-100 placeholder:text-neutral-500 focus:border-[#0dbd7f] focus:outline-none focus:ring-2 focus:ring-[#0dbd7f]/25"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300"
              aria-label="Toggle password visibility"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0dbd7f] px-4 py-2.5 text-sm font-bold text-neutral-950 transition hover:bg-[#0aa870] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <ShieldCheck className="h-4 w-4" />
          {loading
            ? "Authenticating..."
            : mode === "login"
              ? "Sign In with JWT"
              : "Create Admin Account"}
        </button>
      </form>

      <div className="mt-6 rounded-xl border border-[#262626] bg-[#111111] p-3.5 text-xs text-neutral-400">
        <p className="font-semibold text-neutral-200">First-time VPS Deploy</p>
        <p className="mt-0.5 leading-relaxed">
          On a fresh database, sign in using your{" "}
          <code className="rounded bg-[#222222] px-1.5 py-0.5 font-mono text-[11px] text-[#0dbd7f]">
            ADMIN_EMAIL
          </code>{" "}
          and{" "}
          <code className="rounded bg-[#222222] px-1.5 py-0.5 font-mono text-[11px] text-[#0dbd7f]">
            ADMIN_PASSWORD
          </code>{" "}
          from <code className="font-mono text-[11px] text-neutral-300">.env</code>.
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#111111] p-4">
      <Suspense
        fallback={
          <div className="h-96 w-full max-w-md animate-pulse rounded-2xl bg-[#181818]" />
        }
      >
        <LoginForm />
      </Suspense>
    </main>
  );
}
