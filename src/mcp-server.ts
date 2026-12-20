import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createClientFromEnv, EmaApiClient, EmaApiError } from "./client.js";
import { evaluatePostcode } from "./coverage.js";

export type ClientProvider = () => EmaApiClient;

function okJson(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err: unknown) {
  if (err instanceof EmaApiError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              error: err.message,
              status: err.status,
              code: err.code,
              field: err.field,
            },
            null,
            2
          ),
        },
      ],
    };
  }
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: err instanceof Error ? err.message : String(err) }, null, 2),
      },
    ],
  };
}

export function createEmaMcpServer(getClient: ClientProvider = () => createClientFromEnv()): McpServer {
  const server = new McpServer({
    name: "ema-kurer",
    version: "0.1.0",
  });

  server.tool(
    "check_health",
    "Check that the EMA Kurer Customer API v1 is enabled and the configured X-EMA-API-Key is valid (returns live vs. test key mode). Calls GET /api/v1/health.",
    {},
    async () => {
      try {
        const result = await getClient().health();
        return okJson(result);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    "check_coverage",
    "Check locally whether a Danish postal code falls within EMA Kurer's official Sjælland coverage rules (1000-3699 and 4000-4799, excluding Bornholm 3700-3799 and non-bridged ferry islands 4244, 4245, 4305, 4592). Does not make a network call.",
    {
      postalCode: z.string().describe("4-digit Danish postal code, e.g. '4600' or '2200'."),
      country: z.string().optional().default("DK").describe("ISO country code (only DK is covered)."),
    },
    async ({ postalCode, country }) => {
      return okJson(evaluatePostcode(postalCode, country));
    }
  );

  server.tool(
    "create_shipment",
    "Create a parcel shipment with EMA Kurer (or return the existing parcel if orderReference already exists). Calls POST /api/v1/parcels. Max weight 11 kg, dry standard parcels on Sjælland (Monday-Friday).",
    {
      orderReference: z.string().min(1).describe("Shop or platform order reference (idempotency key per customer, trimmed, case-sensitive)."),
      recipientName: z.string().min(1).describe("Recipient full name."),
      deliveryAddress: z.string().min(1).describe("Street and house number (e.g. 'Nørrebrogade 45')."),
      deliveryPostal: z.string().min(4).describe("4-digit Danish postal code on Sjælland (e.g. '4600')."),
      deliveryCity: z.string().optional().describe("Recipient city (optional)."),
      deliveryAddress2: z.string().optional().describe("Floor, side, or door (e.g. '2. tv')."),
      careOf: z.string().optional().describe("c/o or attention line."),
      recipientCompany: z.string().optional().describe("Recipient company name."),
      recipientPhone: z.string().optional().describe("Recipient phone number (e.g. '+4522334455')."),
      recipientEmail: z.string().optional().describe("Recipient email address."),
      serviceType: z
        .enum([
          "SAME_DAY_EVENING",
          "EVENING",
          "AFTEN",
          "AFTENLEVERING",
          "EXPRESS",
          "SAME_DAY",
          "NEXT_DAY",
          "WITHIN_2_DAYS",
          "STANDARD",
        ])
        .optional()
        .describe("Service code. SAME_DAY_EVENING = evening 18:15-22:30; EXPRESS = same day 08:00-22:00; NEXT_DAY; WITHIN_2_DAYS."),
      source: z.enum(["api_v1", "woocommerce", "shopify"]).optional().default("api_v1").describe("Order source tag."),
      weightKg: z.number().positive().max(11).optional().describe("Parcel weight in kg (> 0 and <= 11)."),
      codAmountDkk: z.number().min(0).optional().describe("Optional cash-on-delivery amount in DKK."),
    },
    async (args) => {
      try {
        const result = await getClient().createShipment(args);
        return okJson(result);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    "list_shipments",
    "List EMA Kurer parcels matching an exact orderReference for the authenticated customer, oldest first. Calls GET /api/v1/parcels?orderReference=...",
    {
      orderReference: z.string().min(1).describe("Exact order reference to look up."),
    },
    async ({ orderReference }) => {
      try {
        const result = await getClient().listShipmentsByOrderReference(orderReference);
        return okJson(result);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    "track_shipment",
    "Get current status, Danish statusLabel, delivery address, and chronological event timeline for a parcel. Calls GET /api/v1/parcels/{trackingNumber}.",
    {
      trackingNumber: z.string().min(1).describe("EMA Kurer tracking number (e.g. 'EMA261208A1B2C3'). Case-insensitive."),
    },
    async ({ trackingNumber }) => {
      try {
        const result = await getClient().trackShipment(trackingNumber);
        return okJson(result);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    "get_label",
    "Download a 10x15 cm shipping label as PDF (base64) or ZPL (raw ZPL text + base64). Note: the first label download for a CREATED parcel moves it to READY_FOR_PICKUP. Calls GET /api/v1/parcels/{trackingNumber}/label.{pdf|zpl}.",
    {
      trackingNumber: z.string().min(1).describe("EMA Kurer tracking number."),
      format: z.enum(["pdf", "zpl"]).optional().default("pdf").describe("Label format: 'pdf' (10x15 cm PDF) or 'zpl' (203 dpi ZPL)."),
    },
    async ({ trackingNumber, format }) => {
      try {
        const label = await getClient().getLabel(trackingNumber, format);
        return okJson({
          trackingNumber: label.trackingNumber,
          format: label.format,
          contentType: label.contentType,
          fileName: label.fileName,
          sizeBytes: label.sizeBytes,
          base64: label.data.toString("base64"),
          ...(label.format === "zpl" ? { zpl: label.data.toString("utf8") } : {}),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    "cancel_shipment",
    "Cancel an EMA Kurer shipment that has not yet been picked up (status CREATED, LABEL_GENERATED, or READY_FOR_PICKUP). Calls POST /api/v1/parcels/{trackingNumber}/cancel.",
    {
      trackingNumber: z.string().min(1).describe("EMA Kurer tracking number."),
      reason: z.string().optional().describe("Optional cancellation reason stored on the cancel event."),
    },
    async ({ trackingNumber, reason }) => {
      try {
        const result = await getClient().cancelShipment(trackingNumber, reason);
        return okJson(result);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    "get_proof_of_delivery",
    "Read stored proof of delivery (deliveredAt, recipientName, deliveryNote, coordinates, photoUrl, signatureUrl) once a parcel has been delivered. Calls GET /api/v1/parcels/{trackingNumber}/pod.",
    {
      trackingNumber: z.string().min(1).describe("EMA Kurer tracking number."),
    },
    async ({ trackingNumber }) => {
      try {
        const result = await getClient().getProofOfDelivery(trackingNumber);
        return okJson(result);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
