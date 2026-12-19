import { NextResponse } from 'next/server';
const { kitResponse } = require('../../../desktop/kit-http.cjs');
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) { return kitResponse(request, 'manifest') as NextResponse; }
