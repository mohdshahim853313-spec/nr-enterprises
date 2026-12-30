"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

const ALLOWED_ADMIN_EMAILS = new Set([
  "nasimshah2441@gmail.com",
  "ahadglobalrugs@gmail.com",
]);

const UNLOCK_STORAGE_KEY = "nr_admin_unlocked_email";

function isLocalhostHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

export default function AdminAuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [authState, setAuthState] = useState<
    "checking" | "signed_out" | "unauthorized" | "locked" | "unlocked"
  >("checking");
  const [isLocal, setIsLocal] = useState(false);
  const [userEmail, setUserEmail] = useState<string>("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    // Bypass admin login & password gate on localhost only
    if (isLocalhostHost()) {
      setIsLocal(true);
      setAuthState("unlocked");
      return;
    }

    let mounted = true;

    const evaluateSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!mounted) return;

        if (!session?.user?.email) {
          setUserEmail("");
          sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
          setAuthState("signed_out");
          return;
        }

        const email = session.user.email.trim().toLowerCase();
        setUserEmail(email);

        if (!ALLOWED_ADMIN_EMAILS.has(email)) {
          sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
          setAuthState("unauthorized");
          return;
        }

        const unlockedEmail = sessionStorage.getItem(UNLOCK_STORAGE_KEY);
        if (unlockedEmail && unlockedEmail.trim().toLowerCase() === email) {
          setAuthState("unlocked");
        } else {
          setAuthState("locked");
        }
      } catch {
        if (mounted) setAuthState("signed_out");
      }
    };

    evaluateSession();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      if (!session?.user?.email) {
        setUserEmail("");
        sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
        setAuthState("signed_out");
        return;
      }
      const email = session.user.email.trim().toLowerCase();
      setUserEmail(email);
      if (!ALLOWED_ADMIN_EMAILS.has(email)) {
        sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
        setAuthState("unauthorized");
      } else {
        const unlockedEmail = sessionStorage.getItem(UNLOCK_STORAGE_KEY);
        setAuthState(unlockedEmail === email ? "unlocked" : "locked");
      }
    });

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setErrorMsg("Please enter the admin password.");
      return;
    }

    setIsVerifying(true);
    setErrorMsg("");

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        setAuthState("signed_out");
        return;
      }

      const res = await fetch("/api/admin/auth/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || "Incorrect admin password.");
        return;
      }

      const verifiedEmail = String(data.email || userEmail).trim().toLowerCase();
      sessionStorage.setItem(UNLOCK_STORAGE_KEY, verifiedEmail);
      setPassword("");
      setAuthState("unlocked");
    } catch {
      setErrorMsg("Unable to verify password. Please try again.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSignOutAndSwitch = async () => {
    sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
    await supabase.auth.signOut();
    router.push("/login?redirect=/admin");
  };

  const handleLock = () => {
    sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
    setPassword("");
    setErrorMsg("");
    setAuthState("locked");
  };

  if (authState === "checking") {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center px-4">
        <div className="w-10 h-10 border-4 border-[#4A1017] border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-xs font-heading font-bold uppercase tracking-[0.2em] text-[#4A1017]">
          Verifying Admin Access...
        </p>
      </div>
    );
  }

  if (authState === "signed_out") {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#4A1017]/20 rounded-2xl shadow-xl overflow-hidden">
          <div className="bg-[#2B070B] px-6 py-5 text-center border-b border-[#4A1017]">
            <p className="text-[10px] font-heading font-bold uppercase tracking-[0.25em] text-[#C19A6B] mb-1">
              NR Enterprises Atelier
            </p>
            <h1 className="text-xl font-heading font-bold text-[#FAF5EB]">
              Admin Sign In Required
            </h1>
          </div>
          <div className="p-6 sm:p-7 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-full bg-[#FAF5EB] border border-[#4A1017]/15 flex items-center justify-center">
              <svg className="w-7 h-7 text-[#4A1017]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <p className="text-sm text-[#5A4E42] leading-relaxed">
              Please sign in with an authorized administrator Gmail account to continue to the admin panel.
            </p>
            <div className="space-y-2.5">
              <Link
                href="/login?redirect=/admin"
                className="block w-full py-3.5 px-5 rounded-xl bg-[#2B070B] hover:bg-[#3D0C12] text-[#FAF5EB] text-xs font-heading font-bold uppercase tracking-[0.16em] transition-colors shadow-sm"
              >
                Sign In to Admin →
              </Link>
              <Link
                href="/"
                className="block w-full py-2.5 px-5 rounded-xl text-xs font-heading font-semibold uppercase tracking-wider text-[#7A7065] hover:text-[#2B070B] transition-colors"
              >
                Back to Storefront
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (authState === "unauthorized") {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-red-200 rounded-2xl shadow-xl overflow-hidden">
          <div className="bg-[#2B070B] px-6 py-5 text-center border-b border-[#4A1017]">
            <p className="text-[10px] font-heading font-bold uppercase tracking-[0.25em] text-[#C19A6B] mb-1">
              Restricted Area
            </p>
            <h1 className="text-xl font-heading font-bold text-[#FAF5EB]">
              Access Denied
            </h1>
          </div>
          <div className="p-6 sm:p-7 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-full bg-red-50 border border-red-200 flex items-center justify-center">
              <svg className="w-7 h-7 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
              </svg>
            </div>
            <div className="space-y-1.5">
              <p className="text-sm text-[#5A4E42]">
                Your signed-in account is not authorized to access the admin panel:
              </p>
              <p className="text-xs font-mono bg-[#FAF5EB] border border-[#DFD8CC] text-[#2B070B] px-3 py-1.5 rounded-lg inline-block">
                {userEmail}
              </p>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleSignOutAndSwitch}
                className="w-full py-3.5 px-5 rounded-xl bg-[#2B070B] hover:bg-[#3D0C12] text-[#FAF5EB] text-xs font-heading font-bold uppercase tracking-[0.16em] transition-colors cursor-pointer"
              >
                Sign Out &amp; Switch Account
              </button>
              <Link
                href="/"
                className="block w-full py-2.5 px-5 rounded-xl text-xs font-heading font-semibold uppercase tracking-wider text-[#7A7065] hover:text-[#2B070B] transition-colors"
              >
                Return to Storefront
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (authState === "locked") {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#4A1017]/20 rounded-2xl shadow-xl overflow-hidden">
          <div className="bg-[#2B070B] px-6 py-5 text-center border-b border-[#4A1017]">
            <p className="text-[10px] font-heading font-bold uppercase tracking-[0.25em] text-[#C19A6B] mb-1">
              NR Enterprises Admin Security
            </p>
            <h1 className="text-xl font-heading font-bold text-[#FAF5EB]">
              Enter Admin Password
            </h1>
          </div>
          <form onSubmit={handleUnlock} className="p-6 sm:p-7 space-y-5">
            <div className="bg-[#FAF5EB] border border-[#DFD8CC] rounded-xl px-4 py-3 text-center">
              <p className="text-[10px] uppercase tracking-wider text-[#8C6B38] font-bold">
                Authorized Account Verified
              </p>
              <p className="text-xs font-semibold text-[#2B070B] mt-0.5 truncate">
                {userEmail}
              </p>
            </div>

            <div>
              <label
                htmlFor="nr-admin-password"
                className="block text-[11px] font-heading font-bold uppercase tracking-wider text-[#3A332C] mb-2"
              >
                Admin Password
              </label>
              <div className="relative">
                <input
                  id="nr-admin-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMsg) setErrorMsg("");
                  }}
                  placeholder="Enter admin password"
                  autoFocus
                  autoComplete="current-password"
                  className="w-full border border-[#DFD8CC] focus:border-[#4A1017] rounded-xl px-4 py-3 pr-11 text-sm text-[#2B070B] outline-none transition-colors bg-[#FAF8F5]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7A7065] hover:text-[#2B070B] cursor-pointer text-xs font-semibold"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {errorMsg && (
                <p className="mt-2 text-xs text-red-600 font-medium">{errorMsg}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isVerifying}
              className="w-full py-3.5 px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs font-heading font-bold uppercase tracking-[0.16em] transition-colors shadow-sm cursor-pointer"
            >
              {isVerifying ? "Verifying..." : "Unlock Admin Panel"}
            </button>

            <div className="flex items-center justify-between pt-1 text-[11px]">
              <button
                type="button"
                onClick={handleSignOutAndSwitch}
                className="text-[#7A7065] hover:text-[#2B070B] font-semibold cursor-pointer"
              >
                Switch Account
              </button>
              <Link
                href="/"
                className="text-[#7A7065] hover:text-[#2B070B] font-semibold"
              >
                Back to Site
              </Link>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <>
      {children}
      {!isLocal && (
        <button
          type="button"
          onClick={handleLock}
          title="Lock Admin Panel"
          className="fixed bottom-4 left-4 z-[90] px-3.5 py-2 rounded-full bg-[#2B070B] hover:bg-[#3D0C12] text-[#FAF5EB] border border-[#4A1017] text-[10px] font-heading font-bold uppercase tracking-wider shadow-lg cursor-pointer transition-all"
        >
          🔒 Lock Admin
        </button>
      )}
    </>
  );
}
