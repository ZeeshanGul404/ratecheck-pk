import { NextResponse } from "next/server";
import { getRates } from "@/lib/rates-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rates = await getRates();
    return NextResponse.json(rates, {
      headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=120" },
    });
  } catch {
    return NextResponse.json(
      { error: "Rates are unavailable right now. Please try again in a minute." },
      { status: 502 },
    );
  }
}
