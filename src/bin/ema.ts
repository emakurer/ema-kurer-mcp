#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { Command } from "commander";
import { createClientFromEnv, EmaApiError } from "../client.js";
import { evaluatePostcode } from "../coverage.js";
import type { LabelFormat, ParcelSource, ServiceTypeInput } from "../types.js";

function handleError(err: unknown): never {
  if (err instanceof EmaApiError) {
    console.error(`Error [${err.code}] (HTTP ${err.status}): ${err.message}${err.field ? ` (field: ${err.field})` : ""}`);
  } else {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exit(1);
}

export function buildCli(): Command {
  const program = new Command();

  program
    .name("ema")
    .description("EMA Kurer CLI — create shipments, download 10x15 cm PDF/ZPL labels, track parcels, and check Sjælland coverage via Customer API v1.")
    .version("0.1.0");

  // ema config test
  const configCmd = program.command("config").description("Verify API configuration and connectivity");
  configCmd
    .command("test")
    .description("Test EMA_API_KEY and EMA_API_BASE_URL against GET /api/v1/health")
    .option("--json", "Output raw JSON")
    .action(async (opts: { json?: boolean }) => {
      try {
        const client = createClientFromEnv();
        const res = await client.health();
        if (opts.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(`OK: EMA Kurer API ${res.version} (${res.feature}) at ${client.baseUrl} — mode: ${res.test ? "TEST" : "LIVE"}`);
        }
      } catch (err) {
        handleError(err);
      }
    });

  // ema coverage check <postalCode>
  const coverageCmd = program.command("coverage").description("Check Sjælland postal-code coverage locally");
  coverageCmd
    .command("check <postalCode>")
    .description("Check if a Danish postal code is covered by EMA Kurer on Sjælland")
    .option("-c, --country <code>", "ISO country code", "DK")
    .option("--json", "Output raw JSON")
    .action((postalCode: string, opts: { country: string; json?: boolean }) => {
      const result = evaluatePostcode(postalCode, opts.country);
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`${result.eligible ? "COVERED" : "NOT COVERED"} (${result.normalizedPostal ?? postalCode}): ${result.reason}`);
        if (result.deliveryWindow) {
          console.log(`Window: ${result.deliveryWindow}`);
        }
      }
      if (!result.eligible) {
        process.exitCode = 2;
      }
    });

  // ema shipment ...
  const shipmentCmd = program.command("shipment").description("Create, list, track, cancel, and inspect EMA Kurer shipments");

  shipmentCmd
    .command("create")
    .description("Create a shipment via POST /api/v1/parcels")
    .requiredOption("--order <orderReference>", "Order reference (idempotency key per customer)")
    .requiredOption("--name <recipientName>", "Recipient full name")
    .requiredOption("--address <deliveryAddress>", "Street and house number")
    .requiredOption("--postal <deliveryPostal>", "4-digit Danish postal code on Sjælland")
    .option("--city <deliveryCity>", "Recipient city")
    .option("--address2 <deliveryAddress2>", "Floor, side, or door (e.g. '2. tv')")
    .option("--care-of <careOf>", "c/o or attention line")
    .option("--company <recipientCompany>", "Recipient company name")
    .option("--phone <recipientPhone>", "Recipient phone number")
    .option("--email <recipientEmail>", "Recipient email address")
    .option(
      "--service <serviceType>",
      "Service type (SAME_DAY_EVENING, EVENING, AFTEN, AFTENLEVERING, EXPRESS, SAME_DAY, NEXT_DAY, WITHIN_2_DAYS, STANDARD)"
    )
    .option("--source <source>", "Source tag (api_v1, woocommerce, shopify)", "api_v1")
    .option("--weight <weightKg>", "Weight in kg (> 0 and <= 11)")
    .option("--cod <codAmountDkk>", "Cash-on-delivery amount in DKK")
    .option("--json", "Output raw JSON")
    .action(async (opts) => {
      try {
        const client = createClientFromEnv();
        const res = await client.createShipment({
          orderReference: opts.order,
          recipientName: opts.name,
          deliveryAddress: opts.address,
          deliveryPostal: opts.postal,
          deliveryCity: opts.city,
          deliveryAddress2: opts.address2,
          careOf: opts.careOf,
          recipientCompany: opts.company,
          recipientPhone: opts.phone,
          recipientEmail: opts.email,
          serviceType: opts.service as ServiceTypeInput | undefined,
          source: opts.source as ParcelSource | undefined,
          weightKg: opts.weight !== undefined ? Number(opts.weight) : undefined,
          codAmountDkk: opts.cod !== undefined ? Number(opts.cod) : undefined,
        });
        if (opts.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(
            `${res.duplicate ? "Existing (duplicate)" : "Created"} parcel: ${res.parcel.trackingNumber} [${res.parcel.status}]${res.parcel.test ? " (TEST)" : ""}`
          );
          if (res.parcel.trackingUrl) {
            console.log(`Tracking URL: ${res.parcel.trackingUrl}`);
          }
          if (res.warning) {
            console.log(`Warning [${res.warning.code}]: ${res.warning.message}`);
          }
        }
      } catch (err) {
        handleError(err);
      }
    });

  shipmentCmd
    .command("list")
    .description("List parcels for an exact orderReference via GET /api/v1/parcels?orderReference=...")
    .requiredOption("--order <orderReference>", "Order reference")
    .option("--json", "Output raw JSON")
    .action(async (opts: { order: string; json?: boolean }) => {
      try {
        const client = createClientFromEnv();
        const res = await client.listShipmentsByOrderReference(opts.order);
        if (opts.json) {
          console.log(JSON.stringify(res, null, 2));
        } else if (res.parcels.length === 0) {
          console.log(`No parcels found for orderReference "${opts.order}".`);
        } else {
          for (const p of res.parcels) {
            console.log(`${p.trackingNumber}  ${p.status}${p.test ? " (TEST)" : ""}  ${p.trackingUrl ?? ""}`);
          }
        }
      } catch (err) {
        handleError(err);
      }
    });

  shipmentCmd
    .command("track <trackingNumber>")
    .description("Track a shipment and view its event timeline via GET /api/v1/parcels/{trackingNumber}")
    .option("--json", "Output raw JSON")
    .action(async (trackingNumber: string, opts: { json?: boolean }) => {
      try {
        const client = createClientFromEnv();
        const res = await client.trackShipment(trackingNumber);
        if (opts.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(`${res.trackingNumber} — ${res.status}${res.statusLabel ? ` (${res.statusLabel})` : ""}${res.test ? " [TEST]" : ""}`);
          console.log(`Recipient: ${res.recipientName}, ${res.deliveryPostal} ${res.deliveryCity}`);
          if (res.trackingUrl) {
            console.log(`Tracking URL: ${res.trackingUrl}`);
          }
          if (res.timeline.length > 0) {
            console.log("Timeline:");
            for (const ev of res.timeline) {
              console.log(`  ${ev.at}  ${ev.status}${ev.statusLabel ? ` (${ev.statusLabel})` : ""}${ev.note ? ` — ${ev.note}` : ""}`);
            }
          }
        }
      } catch (err) {
        handleError(err);
      }
    });

  shipmentCmd
    .command("cancel <trackingNumber>")
    .description("Cancel a shipment before pickup via POST /api/v1/parcels/{trackingNumber}/cancel")
    .option("--reason <reason>", "Optional cancellation reason")
    .option("--json", "Output raw JSON")
    .action(async (trackingNumber: string, opts: { reason?: string; json?: boolean }) => {
      try {
        const client = createClientFromEnv();
        const res = await client.cancelShipment(trackingNumber, opts.reason);
        if (opts.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(
            `${res.alreadyCancelled ? "Already cancelled" : "Cancelled"}: ${res.parcel.trackingNumber} [${res.parcel.status}]`
          );
        }
      } catch (err) {
        handleError(err);
      }
    });

  shipmentCmd
    .command("pod <trackingNumber>")
    .description("Fetch proof of delivery via GET /api/v1/parcels/{trackingNumber}/pod")
    .option("--json", "Output raw JSON")
    .action(async (trackingNumber: string, opts: { json?: boolean }) => {
      try {
        const client = createClientFromEnv();
        const res = await client.getProofOfDelivery(trackingNumber);
        if (opts.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(`POD for ${res.trackingNumber}: deliveredAt=${res.deliveredAt ?? "n/a"}, recipient=${res.recipientName ?? "n/a"}`);
          if (res.deliveryNote) console.log(`Note: ${res.deliveryNote}`);
          if (res.photoUrl) console.log(`Photo: ${res.photoUrl}`);
          if (res.signatureUrl) console.log(`Signature: ${res.signatureUrl}`);
        }
      } catch (err) {
        handleError(err);
      }
    });

  // ema label get <trackingNumber>
  const labelCmd = program.command("label").description("Download 10x15 cm shipping labels (PDF or ZPL)");
  labelCmd
    .command("get <trackingNumber>")
    .description("Download a shipping label via GET /api/v1/parcels/{trackingNumber}/label.{pdf|zpl}")
    .option("-f, --format <format>", "Label format: pdf or zpl", "pdf")
    .option("-o, --out <filePath>", "Write label bytes to a file")
    .option("--json", "Output JSON metadata + base64 (when not using --out)")
    .action(async (trackingNumber: string, opts: { format: string; out?: string; json?: boolean }) => {
      try {
        const fmt: LabelFormat = opts.format === "zpl" ? "zpl" : "pdf";
        const client = createClientFromEnv();
        const label = await client.getLabel(trackingNumber, fmt);
        if (opts.out) {
          await writeFile(opts.out, label.data);
          console.log(`Saved ${label.format.toUpperCase()} label (${label.sizeBytes} bytes) to ${opts.out}`);
        } else if (opts.json) {
          console.log(
            JSON.stringify(
              {
                trackingNumber: label.trackingNumber,
                format: label.format,
                contentType: label.contentType,
                fileName: label.fileName,
                sizeBytes: label.sizeBytes,
                base64: label.data.toString("base64"),
              },
              null,
              2
            )
          );
        } else if (label.format === "zpl") {
          process.stdout.write(label.data.toString("utf8"));
        } else {
          console.log(
            `Fetched PDF label ${label.fileName} (${label.sizeBytes} bytes). Pass --out <file.pdf> to save or --json for base64.`
          );
        }
      } catch (err) {
        handleError(err);
      }
    });

  return program;
}

const isDirectRun =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("/ema.js") || process.argv[1].endsWith("\\ema.js") || process.argv[1].endsWith("/ema"));

if (isDirectRun) {
  buildCli().parseAsync(process.argv).catch(handleError);
}
