import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";

const files = new Set(["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]);

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!files.has(file)) return new NextResponse(null, { status: 404 });

  const source = await readFile(join(process.cwd(), "node_modules/maplibre-gl/dist", file));
  return new NextResponse(source, {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
}
