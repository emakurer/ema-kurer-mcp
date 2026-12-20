import test from "node:test";
import assert from "node:assert/strict";
import { EmaApiClient, EmaApiError, normalizeBaseUrl, redactSecret } from "../src/client.js";
import { evaluatePostcode } from "../src/coverage.js";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

test("normalizeBaseUrl strips trailing slashes and /api/v1", () => {
  assert.equal(normalizeBaseUrl(""), "https://api.emakurer.dk");
  assert.equal(normalizeBaseUrl("https://api.emakurer.dk/"), "https://api.emakurer.dk");
  assert.equal(normalizeBaseUrl("https://api.emakurer.dk/api/v1"), "https://api.emakurer.dk");
  assert.equal(normalizeBaseUrl("https://staging.emakurer.dk/api/v1/"), "https://staging.emakurer.dk");
});

test("redactSecret never leaks API key in messages", () => {
  assert.equal(redactSecret("Key ema_test_secret123 failed", "ema_test_secret123"), "Key *** failed");
});

test("evaluatePostcode matches official Sjælland coverage rules", () => {
  assert.equal(evaluatePostcode("4600").eligible, true);
  assert.equal(evaluatePostcode("DK-2200").eligible, true);
  assert.equal(evaluatePostcode("3700").eligible, false); // Bornholm
  assert.equal(evaluatePostcode("4244").eligible, false); // Agersø ferry island
  assert.equal(evaluatePostcode("4800").eligible, false); // Lolland-Falster
  assert.equal(evaluatePostcode("5000").eligible, false); // Fyn
  assert.equal(evaluatePostcode("8000").eligible, false); // Jylland
  assert.equal(evaluatePostcode("2200", "SE").eligible, false);
});

test("EmaApiClient covers all 8 Customer API v1 endpoints with X-EMA-API-Key", async () => {
  const calls: { url: string; method: string; apiKey: string | null; body: string | null }[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? init.body : null;
    calls.push({ url, method, apiKey: headers.get("X-EMA-API-Key"), body });

    if (url.endsWith("/api/v1/health")) {
      return jsonResponse({ ok: true, version: "v1", feature: "CUSTOMER_API_V1", test: true });
    }
    if (url.endsWith("/api/v1/parcels") && method === "POST") {
      const parsed = JSON.parse(body ?? "{}");
      if (parsed.orderReference === "DUP-1") {
        return jsonResponse(
          {
            duplicate: true,
            parcel: {
              id: "pcl_1",
              trackingNumber: "EMA261220ABC123",
              status: "CREATED",
              trackingUrl: "https://portal.emakurer.dk/track/tok1",
              test: true,
            },
          },
          200
        );
      }
      return jsonResponse(
        {
          parcel: {
            id: "pcl_2",
            trackingNumber: "EMA261220XYZ999",
            status: "CREATED",
            trackingUrl: "https://portal.emakurer.dk/track/tok2",
            test: true,
          },
          warning: null,
        },
        201
      );
    }
    if (url.includes("/api/v1/parcels?orderReference=ORD-1")) {
      return jsonResponse({
        parcels: [
          {
            id: "pcl_2",
            trackingNumber: "EMA261220XYZ999",
            status: "CREATED",
            trackingUrl: "https://portal.emakurer.dk/track/tok2",
            test: true,
          },
        ],
      });
    }
    if (url.endsWith("/api/v1/parcels/EMA261220XYZ999")) {
      return jsonResponse({
        trackingNumber: "EMA261220XYZ999",
        status: "READY_FOR_PICKUP",
        statusLabel: "Klar til afhentning",
        trackingUrl: "https://portal.emakurer.dk/track/tok2",
        orderReference: "ORD-1",
        test: true,
        serviceType: "SAME_DAY_EVENING",
        recipientName: "Anna Jensen",
        deliveryAddress: "Nørrebrogade 45",
        deliveryCity: "København N",
        deliveryPostal: "2200",
        timeline: [{ status: "CREATED", statusLabel: "Oprettet", at: "2026-12-20T10:00:00.000Z" }],
      });
    }
    if (url.endsWith("/api/v1/parcels/EMA261220XYZ999/label.pdf")) {
      return new Response(Buffer.from("%PDF-1.4 mock"), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      });
    }
    if (url.endsWith("/api/v1/parcels/EMA261220XYZ999/label.zpl")) {
      return new Response("^XA^FO50,50^FDEKSEMPEL - IKKE GYLDIG^FS^XZ", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    if (url.endsWith("/api/v1/parcels/EMA261220XYZ999/cancel") && method === "POST") {
      return jsonResponse({
        cancelled: true,
        alreadyCancelled: false,
        parcel: {
          id: "pcl_2",
          trackingNumber: "EMA261220XYZ999",
          status: "CANCELLED",
          trackingUrl: "https://portal.emakurer.dk/track/tok2",
          test: true,
        },
      });
    }
    if (url.endsWith("/api/v1/parcels/EMA261220XYZ999/pod")) {
      return jsonResponse({
        trackingNumber: "EMA261220XYZ999",
        test: false,
        deliveredAt: "2026-12-20T19:45:00.000Z",
        recipientName: "Anna Jensen",
        deliveryNote: "Stillet ved hoveddør",
        latitude: 55.69,
        longitude: 12.55,
        photoUrl: "https://portal.emakurer.dk/pod/photo.jpg",
        signatureUrl: null,
      });
    }

    return jsonResponse({ error: "Not found", code: "PARCEL_NOT_FOUND" }, 404);
  };

  const client = new EmaApiClient({
    apiKey: "ema_test_mock_key",
    baseUrl: "https://api.emakurer.dk/api/v1",
    fetchImpl: mockFetch,
  });

  const health = await client.health();
  assert.equal(health.ok, true);
  assert.equal(health.test, true);

  const created = await client.createShipment({
    orderReference: "ORD-1",
    recipientName: "Anna Jensen",
    deliveryAddress: "Nørrebrogade 45",
    deliveryPostal: "2200",
    deliveryCity: "København N",
    serviceType: "SAME_DAY_EVENING",
    weightKg: 1.5,
  });
  assert.equal(created.duplicate, false);
  assert.equal(created.parcel.trackingNumber, "EMA261220XYZ999");

  const dup = await client.createShipment({
    orderReference: "DUP-1",
    recipientName: "Anna Jensen",
    deliveryAddress: "Nørrebrogade 45",
    deliveryPostal: "2200",
  });
  assert.equal(dup.duplicate, true);

  const listed = await client.listShipmentsByOrderReference("ORD-1");
  assert.equal(listed.parcels.length, 1);

  const tracked = await client.trackShipment("EMA261220XYZ999");
  assert.equal(tracked.status, "READY_FOR_PICKUP");
  assert.equal(tracked.timeline.length, 1);

  const pdf = await client.getLabel("EMA261220XYZ999", "pdf");
  assert.equal(pdf.format, "pdf");
  assert.equal(pdf.data.toString("utf8"), "%PDF-1.4 mock");

  const zpl = await client.getLabel("EMA261220XYZ999", "zpl");
  assert.equal(zpl.format, "zpl");
  assert.ok(zpl.data.toString("utf8").includes("^XA"));

  const cancelled = await client.cancelShipment("EMA261220XYZ999", "Customer cancelled");
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.parcel.status, "CANCELLED");

  const pod = await client.getProofOfDelivery("EMA261220XYZ999");
  assert.equal(pod.deliveryNote, "Stillet ved hoveddør");

  assert.equal(calls.length, 9);
  for (const c of calls) {
    assert.equal(c.apiKey, "ema_test_mock_key");
  }
});

test("EmaApiClient surfaces structured API errors and redacts secret", async () => {
  const mockFetch: typeof fetch = async () =>
    jsonResponse(
      {
        error: "Rejected key ema_test_secret999",
        code: "INVALID_API_KEY",
        field: null,
      },
      401
    );

  const client = new EmaApiClient({ apiKey: "ema_test_secret999", fetchImpl: mockFetch });
  await assert.rejects(
    () => client.health(),
    (err: unknown) => {
      assert.ok(err instanceof EmaApiError);
      assert.equal(err.status, 401);
      assert.equal(err.code, "INVALID_API_KEY");
      assert.ok(!err.message.includes("ema_test_secret999"));
      assert.ok(err.message.includes("***"));
      return true;
    }
  );
});
