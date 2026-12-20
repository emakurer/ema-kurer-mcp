import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const execFileAsync = promisify(execFile);
const cliBin = resolve(process.cwd(), "dist/bin/ema.js");

function runCli(args: string[], env: Record<string, string> = {}) {
  return execFileAsync(process.execPath, [cliBin, ...args], {
    env: { ...process.env, ...env },
  });
}

test("CLI --help works cleanly", async () => {
  const { stdout } = await runCli(["--help"]);
  assert.ok(stdout.includes("EMA Kurer CLI"));
  assert.ok(stdout.includes("shipment"));
  assert.ok(stdout.includes("label"));
  assert.ok(stdout.includes("config"));
  assert.ok(stdout.includes("coverage"));
});

test("CLI commands work end-to-end against local mock EMA API server", async () => {
  const server = createServer((req, res) => {
    const key = req.headers["x-ema-api-key"];
    if (key !== "ema_test_cli") {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Ugyldig API-nøgle", code: "INVALID_API_KEY" }));
      return;
    }

    if (req.url === "/api/v1/health" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, version: "v1", feature: "CUSTOMER_API_V1", test: true }));
      return;
    }

    if (req.url === "/api/v1/parcels" && req.method === "POST") {
      res.writeHead(201, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          parcel: {
            id: "pcl_cli_1",
            trackingNumber: "EMA261220CLI001",
            status: "CREATED",
            trackingUrl: "https://portal.emakurer.dk/track/cli1",
            test: true,
          },
          warning: null,
        })
      );
      return;
    }

    if (req.url === "/api/v1/parcels?orderReference=CLI-100" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          parcels: [
            {
              id: "pcl_cli_1",
              trackingNumber: "EMA261220CLI001",
              status: "CREATED",
              trackingUrl: "https://portal.emakurer.dk/track/cli1",
              test: true,
            },
          ],
        })
      );
      return;
    }

    if (req.url === "/api/v1/parcels/EMA261220CLI001" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          trackingNumber: "EMA261220CLI001",
          status: "CREATED",
          statusLabel: "Oprettet",
          trackingUrl: "https://portal.emakurer.dk/track/cli1",
          orderReference: "CLI-100",
          test: true,
          recipientName: "Sofie Lund",
          deliveryCity: "Roskilde",
          deliveryPostal: "4000",
          timeline: [{ status: "CREATED", statusLabel: "Oprettet", at: "2026-12-20T12:00:00.000Z" }],
        })
      );
      return;
    }

    if (req.url === "/api/v1/parcels/EMA261220CLI001/label.pdf" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end(Buffer.from("%PDF-1.4 cli-mock"));
      return;
    }

    if (req.url === "/api/v1/parcels/EMA261220CLI001/cancel" && req.method === "POST") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          cancelled: true,
          alreadyCancelled: false,
          parcel: {
            id: "pcl_cli_1",
            trackingNumber: "EMA261220CLI001",
            status: "CANCELLED",
            trackingUrl: "https://portal.emakurer.dk/track/cli1",
            test: true,
          },
        })
      );
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found", code: "PARCEL_NOT_FOUND" }));
  });

  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const env = { EMA_API_KEY: "ema_test_cli", EMA_API_BASE_URL: baseUrl };

  const tmpDir = await mkdtemp(join(tmpdir(), "ema-cli-test-"));
  try {
    const health = await runCli(["config", "test"], env);
    assert.ok(health.stdout.includes("OK: EMA Kurer API v1"));
    assert.ok(health.stdout.includes("TEST"));

    const cov = await runCli(["coverage", "check", "4000"], env);
    assert.ok(cov.stdout.includes("COVERED (4000)"));

    const create = await runCli(
      [
        "shipment",
        "create",
        "--order",
        "CLI-100",
        "--name",
        "Sofie Lund",
        "--address",
        "Algade 12",
        "--postal",
        "4000",
        "--city",
        "Roskilde",
        "--service",
        "SAME_DAY_EVENING",
        "--json",
      ],
      env
    );
    const createdJson = JSON.parse(create.stdout);
    assert.equal(createdJson.parcel.trackingNumber, "EMA261220CLI001");

    const list = await runCli(["shipment", "list", "--order", "CLI-100"], env);
    assert.ok(list.stdout.includes("EMA261220CLI001"));

    const track = await runCli(["shipment", "track", "EMA261220CLI001"], env);
    assert.ok(track.stdout.includes("Oprettet"));

    const pdfPath = join(tmpDir, "label.pdf");
    const label = await runCli(["label", "get", "EMA261220CLI001", "--format", "pdf", "--out", pdfPath], env);
    assert.ok(label.stdout.includes("Saved PDF label"));
    const savedBytes = await readFile(pdfPath, "utf8");
    assert.equal(savedBytes, "%PDF-1.4 cli-mock");

    const cancel = await runCli(["shipment", "cancel", "EMA261220CLI001", "--reason", "Wrong order"], env);
    assert.ok(cancel.stdout.includes("Cancelled: EMA261220CLI001 [CANCELLED]"));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
});
