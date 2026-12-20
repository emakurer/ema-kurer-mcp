import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { EmaApiClient } from "../src/client.js";
import { createEmaMcpServer } from "../src/mcp-server.js";

function createMockFetch(): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.endsWith("/api/v1/health")) {
      return new Response(JSON.stringify({ ok: true, version: "v1", feature: "CUSTOMER_API_V1", test: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/api/v1/parcels") && method === "POST") {
      return new Response(
        JSON.stringify({
          parcel: {
            id: "pcl_mcp_1",
            trackingNumber: "EMA261220MCP001",
            status: "CREATED",
            trackingUrl: "https://portal.emakurer.dk/track/mcp1",
            test: true,
          },
          warning: null,
        }),
        { status: 201, headers: { "content-type": "application/json" } }
      );
    }
    if (url.includes("/api/v1/parcels?orderReference=MCP-ORD-1")) {
      return new Response(
        JSON.stringify({
          parcels: [
            {
              id: "pcl_mcp_1",
              trackingNumber: "EMA261220MCP001",
              status: "CREATED",
              trackingUrl: "https://portal.emakurer.dk/track/mcp1",
              test: true,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/api/v1/parcels/EMA261220MCP001")) {
      return new Response(
        JSON.stringify({
          trackingNumber: "EMA261220MCP001",
          status: "CREATED",
          statusLabel: "Oprettet",
          trackingUrl: "https://portal.emakurer.dk/track/mcp1",
          orderReference: "MCP-ORD-1",
          test: true,
          recipientName: "Mads Hansen",
          deliveryCity: "Køge",
          deliveryPostal: "4600",
          timeline: [{ status: "CREATED", statusLabel: "Oprettet", at: "2026-12-20T11:00:00.000Z" }],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/api/v1/parcels/EMA261220MCP001/label.zpl")) {
      return new Response("^XA^FO10,10^FDEMA261220MCP001^FS^XZ", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    if (url.endsWith("/api/v1/parcels/EMA261220MCP001/cancel")) {
      return new Response(
        JSON.stringify({
          cancelled: true,
          alreadyCancelled: false,
          parcel: {
            id: "pcl_mcp_1",
            trackingNumber: "EMA261220MCP001",
            status: "CANCELLED",
            trackingUrl: "https://portal.emakurer.dk/track/mcp1",
            test: true,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/api/v1/parcels/EMA261220MCP001/pod")) {
      return new Response(
        JSON.stringify({ error: "POD ikke tilgængelig", code: "POD_NOT_AVAILABLE" }),
        { status: 404, headers: { "content-type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ error: "Not found", code: "NOT_FOUND" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  };
}

function parseTextToolResult(res: Awaited<ReturnType<Client["callTool"]>>) {
  const content = res.content as Array<{ type: string; text?: string }>;
  assert.ok(content.length > 0 && content[0].type === "text" && typeof content[0].text === "string");
  return JSON.parse(content[0].text);
}

test("MCP server lists all 8 tools and executes every tool against mocked API", async () => {
  const apiClient = new EmaApiClient({ apiKey: "ema_test_mcp", fetchImpl: createMockFetch() });
  const mcpServer = createEmaMcpServer(() => apiClient);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  const mcpClient = new Client({ name: "test-client", version: "0.1.0" });
  await Promise.all([mcpServer.connect(serverTransport), mcpClient.connect(clientTransport)]);

  try {
    const listedTools = await mcpClient.listTools();
    const names = listedTools.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "cancel_shipment",
      "check_coverage",
      "check_health",
      "create_shipment",
      "get_label",
      "get_proof_of_delivery",
      "list_shipments",
      "track_shipment",
    ]);

    const health = parseTextToolResult(await mcpClient.callTool({ name: "check_health", arguments: {} }));
    assert.equal(health.ok, true);
    assert.equal(health.test, true);

    const covOk = parseTextToolResult(await mcpClient.callTool({ name: "check_coverage", arguments: { postalCode: "4600" } }));
    assert.equal(covOk.eligible, true);

    const covBad = parseTextToolResult(await mcpClient.callTool({ name: "check_coverage", arguments: { postalCode: "8000" } }));
    assert.equal(covBad.eligible, false);

    const created = parseTextToolResult(
      await mcpClient.callTool({
        name: "create_shipment",
        arguments: {
          orderReference: "MCP-ORD-1",
          recipientName: "Mads Hansen",
          deliveryAddress: "Torvet 1",
          deliveryPostal: "4600",
          deliveryCity: "Køge",
          serviceType: "SAME_DAY_EVENING",
        },
      })
    );
    assert.equal(created.parcel.trackingNumber, "EMA261220MCP001");

    const shipments = parseTextToolResult(
      await mcpClient.callTool({ name: "list_shipments", arguments: { orderReference: "MCP-ORD-1" } })
    );
    assert.equal(shipments.parcels.length, 1);

    const tracked = parseTextToolResult(
      await mcpClient.callTool({ name: "track_shipment", arguments: { trackingNumber: "EMA261220MCP001" } })
    );
    assert.equal(tracked.statusLabel, "Oprettet");

    const label = parseTextToolResult(
      await mcpClient.callTool({ name: "get_label", arguments: { trackingNumber: "EMA261220MCP001", format: "zpl" } })
    );
    assert.equal(label.format, "zpl");
    assert.ok(label.zpl.includes("^XA"));

    const cancelled = parseTextToolResult(
      await mcpClient.callTool({
        name: "cancel_shipment",
        arguments: { trackingNumber: "EMA261220MCP001", reason: "Test cancel" },
      })
    );
    assert.equal(cancelled.cancelled, true);

    const podRes = await mcpClient.callTool({
      name: "get_proof_of_delivery",
      arguments: { trackingNumber: "EMA261220MCP001" },
    });
    assert.equal(podRes.isError, true);
    const podErr = parseTextToolResult(podRes);
    assert.equal(podErr.code, "POD_NOT_AVAILABLE");
  } finally {
    await mcpClient.close();
    await mcpServer.close();
  }
});
