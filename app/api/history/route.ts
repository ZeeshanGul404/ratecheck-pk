import { NextResponse, type NextRequest } from "next/server";
import { isValidAsset } from "@/lib/assets";
import { getHistory } from "@/lib/rates-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const asset = (request.nextUrl.searchParams.get("asset") ?? "").toUpperCase();
  const daysParam = request.nextUrl.searchParams.get("days") ?? "7";
  const days = daysParam === "30" ? 30 : daysParam === "7" ? 7 : NaN;

  if (!isValidAsset(asset) || asset === "PKR") {
    return NextResponse.json({ error: "Unknown asset." }, { status: 400 });
  }
  if (!Number.isFinite(days)) {
    return NextResponse.json({ error: "days must be 7 or 30." }, { status: 400 });
  }

  try {
    const history = await getHistory(asset, days);
    return NextResponse.json(history, {
      headers: { "Cache-Control": "public, max-age=900, stale-while-revalidate=3600" },
    });
  } catch {
    return NextResponse.json(
      { error: "Chart data is unavailable right now. Please try again in a minute." },
      { status: 502 },
    );
  }
}
