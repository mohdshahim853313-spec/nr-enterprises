import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const ALLOWED_ADMIN_EMAILS = new Set([
  "nasimshah2441@gmail.com",
  "ahadglobalrugs@gmail.com",
]);

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ycykuweoprcspzwvcezw.supabase.co";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!token) {
      return NextResponse.json(
        { ok: false, error: "Please sign in with an authorized Gmail account first." },
        { status: 401 }
      );
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);

    if (userErr || !userData?.user?.email) {
      return NextResponse.json(
        { ok: false, error: "Your session has expired. Please sign in again." },
        { status: 401 }
      );
    }

    const email = userData.user.email.trim().toLowerCase();
    if (!ALLOWED_ADMIN_EMAILS.has(email)) {
      return NextResponse.json(
        { ok: false, error: "This account is not authorized to access the admin panel." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const submittedPassword = String(body?.password ?? "");
    const expectedPassword = process.env.ADMIN_PASSWORD || "Bhadohi@123";

    if (!submittedPassword || submittedPassword !== expectedPassword) {
      return NextResponse.json(
        { ok: false, error: "Incorrect admin password. Please try again." },
        { status: 401 }
      );
    }

    return NextResponse.json({
      ok: true,
      email,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Verification failed." },
      { status: 500 }
    );
  }
}
