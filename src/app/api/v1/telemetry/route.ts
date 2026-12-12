import { db } from "@/lib/db";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

const eventSchema = z.object({
  vehicleId: z.string().min(1),
  deviceId: z.string().min(1).max(80),
  occurredAt: z.string().datetime(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(400).nullable().optional(),
  ignition: z.boolean().nullable().optional(),
  odometerKm: z.number().int().min(0).nullable().optional(),
  diagnosticCode: z.string().max(40).optional(),
  externalId: z.string().max(160).optional(),
});

const ingestSchema = z.object({ events: z.array(eventSchema).min(1).max(100) });

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "telemetria:write");
    const { events } = await readJson(request, ingestSchema, 300_000);

    const vehicles = await db.listVeiculos(user.orgId);
    let accepted = 0;
    let duplicates = 0;
    const receivedAt = new Date().toISOString();

    for (const ev of events) {
      if (!vehicles.some((v) => v.id === ev.vehicleId)) {
        throw new ApiError(422, "VEHICLE_NOT_FOUND", `Veículo ${ev.vehicleId} não encontrado nesta organização`);
      }
      const externalId = ev.externalId ?? `${ev.deviceId}|${ev.occurredAt}|${ev.lat},${ev.lng}`;
      const existing =
        (await db.findTelemetryByExternalId(user.orgId, externalId)) ??
        (await db.listTelemetryEvents(user.orgId, ev.vehicleId)).find((e) => e.externalId === externalId);
      if (existing) {
        duplicates += 1;
        continue;
      }
      await db.saveTelemetryEvent({
        orgId: user.orgId,
        userId: user.id,
        vehicleId: ev.vehicleId,
        deviceId: ev.deviceId,
        occurredAt: ev.occurredAt,
        receivedAt,
        lat: ev.lat,
        lng: ev.lng,
        speedKmh: ev.speedKmh ?? null,
        ignition: ev.ignition ?? null,
        odometerKm: ev.odometerKm ?? null,
        diagnosticCode: ev.diagnosticCode,
        externalId,
      });
      accepted += 1;
    }
    return apiResponse({ success: true, accepted, duplicates }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    const vehicleId = new URL(request.url).searchParams.get("vehicleId") || undefined;
    const events = await db.listTelemetryEvents(user.orgId, vehicleId);

    const latestByVehicle = new Map<string, (typeof events)[number]>();
    for (const ev of events) {
      if (!latestByVehicle.has(ev.vehicleId)) latestByVehicle.set(ev.vehicleId, ev);
    }
    const now = Date.now();
    const latest = [...latestByVehicle.values()].map((ev) => ({
      ...ev,
      staleMinutes: Math.floor((now - new Date(ev.occurredAt).getTime()) / 60_000),
    }));
    return apiResponse({ success: true, latest, events: events.slice(0, 100) });
  } catch (error) {
    return errorResponse(error);
  }
}
