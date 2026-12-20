import type {
  ApiErrorBody,
  CancelParcelResponse,
  CreateParcelRequest,
  CreateParcelResponse,
  HealthResponse,
  LabelFormat,
  LabelResponse,
  ParcelListResponse,
  ParcelStatusResponse,
  ProofOfDeliveryResponse,
} from "./types.js";

export const DEFAULT_BASE_URL = "https://api.emakurer.dk";
export const MAX_WEIGHT_KG = 11;
export const USER_AGENT = "EMA-Kurer-MCP-CLI/0.1.0";

export class EmaApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string | null;

  constructor(message: string, status: number, code: string = "API_ERROR", field: string | null = null) {
    super(message);
    this.name = "EmaApiError";
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export interface EmaApiClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

export function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = String(raw ?? "").trim().replace(/\/+$/, "");
  let base = trimmed !== "" ? trimmed : DEFAULT_BASE_URL;
  if (base.endsWith("/api/v1")) {
    base = base.slice(0, -"/api/v1".length).replace(/\/+$/, "");
  }
  return base !== "" ? base : DEFAULT_BASE_URL;
}

export function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("***");
}

export function createClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof fetch
): EmaApiClient {
  const apiKey = (env.EMA_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new EmaApiError(
      "EMA_API_KEY environment variable is required. Set EMA_API_KEY to your ema_test_... or ema_live_... key.",
      401,
      "MISSING_API_KEY"
    );
  }
  return new EmaApiClient({
    apiKey,
    baseUrl: env.EMA_API_BASE_URL,
    fetchImpl,
  });
}

export class EmaApiClient {
  private readonly apiKey: string;
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;

  constructor(options: EmaApiClientOptions) {
    this.apiKey = (options.apiKey ?? "").trim();
    if (!this.apiKey) {
      throw new EmaApiError("EMA Kurer API key is missing.", 401, "MISSING_API_KEY");
    }
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.userAgent = options.userAgent ?? USER_AGENT;
  }

  /** GET /api/v1/health */
  async health(): Promise<HealthResponse> {
    return this.requestJson<HealthResponse>("GET", "/health");
  }

  /** POST /api/v1/parcels */
  async createShipment(input: CreateParcelRequest): Promise<CreateParcelResponse> {
    const orderReference = input.orderReference.trim();
    const recipientName = input.recipientName.trim();
    const deliveryAddress = input.deliveryAddress.trim();
    const deliveryPostal = input.deliveryPostal.trim();

    if (!orderReference || !recipientName || !deliveryAddress || !deliveryPostal) {
      throw new EmaApiError(
        "orderReference, recipientName, deliveryAddress, and deliveryPostal are required.",
        400,
        "MISSING_FIELDS"
      );
    }

    const body: Record<string, unknown> = {
      orderReference,
      recipientName,
      deliveryAddress,
      deliveryPostal,
      source: input.source ?? "api_v1",
    };

    if (input.deliveryCity !== undefined && input.deliveryCity.trim() !== "") {
      body.deliveryCity = input.deliveryCity.trim();
    }
    if (input.recipientPhone !== undefined && input.recipientPhone.trim() !== "") {
      body.recipientPhone = input.recipientPhone.trim();
    }
    if (input.recipientEmail !== undefined && input.recipientEmail.trim() !== "") {
      body.recipientEmail = input.recipientEmail.trim();
    }
    if (input.deliveryAddress2 !== undefined && input.deliveryAddress2.trim() !== "") {
      body.deliveryAddress2 = input.deliveryAddress2.trim();
    }
    if (input.careOf !== undefined && input.careOf.trim() !== "") {
      body.careOf = input.careOf.trim();
    }
    if (input.recipientCompany !== undefined && input.recipientCompany.trim() !== "") {
      body.recipientCompany = input.recipientCompany.trim();
    }
    if (input.serviceType !== undefined) {
      body.serviceType = input.serviceType;
    }
    if (input.weightKg !== undefined) {
      if (!Number.isFinite(input.weightKg) || input.weightKg <= 0 || input.weightKg > MAX_WEIGHT_KG) {
        throw new EmaApiError(
          `weightKg must be greater than 0 and at most ${MAX_WEIGHT_KG} kg.`,
          400,
          "INVALID_WEIGHT",
          "weightKg"
        );
      }
      body.weightKg = Math.round(input.weightKg * 1000) / 1000;
    }
    if (input.codAmountDkk !== undefined) {
      body.codAmountDkk = input.codAmountDkk;
    }

    const raw = await this.requestJson<{
      duplicate?: boolean;
      parcel?: CreateParcelResponse["parcel"];
      warning?: CreateParcelResponse["warning"];
    }>("POST", "/parcels", body);

    if (!raw.parcel?.trackingNumber) {
      throw new EmaApiError("Unexpected response from EMA Kurer: missing parcel.trackingNumber.", 502, "INVALID_RESPONSE");
    }

    return {
      duplicate: raw.duplicate === true,
      parcel: raw.parcel,
      warning: raw.warning ?? null,
    };
  }

  /** GET /api/v1/parcels?orderReference=... */
  async listShipmentsByOrderReference(orderReference: string): Promise<ParcelListResponse> {
    const trimmed = orderReference.trim();
    if (!trimmed) {
      throw new EmaApiError("orderReference is required.", 400, "MISSING_ORDER_REFERENCE", "orderReference");
    }
    const qs = new URLSearchParams({ orderReference: trimmed }).toString();
    return this.requestJson<ParcelListResponse>("GET", `/parcels?${qs}`);
  }

  /** GET /api/v1/parcels/{trackingNumber} */
  async trackShipment(trackingNumber: string): Promise<ParcelStatusResponse> {
    const tn = trackingNumber.trim();
    if (!tn) {
      throw new EmaApiError("trackingNumber is required.", 400, "MISSING_FIELDS", "trackingNumber");
    }
    return this.requestJson<ParcelStatusResponse>("GET", `/parcels/${encodeURIComponent(tn)}`);
  }

  /** GET /api/v1/parcels/{trackingNumber}/label.pdf or label.zpl */
  async getLabel(trackingNumber: string, format: LabelFormat = "pdf"): Promise<LabelResponse> {
    const tn = trackingNumber.trim();
    if (!tn) {
      throw new EmaApiError("trackingNumber is required.", 400, "MISSING_FIELDS", "trackingNumber");
    }
    const fmt: LabelFormat = format === "zpl" ? "zpl" : "pdf";
    const url = `${this.baseUrl}/api/v1/parcels/${encodeURIComponent(tn)}/label.${fmt}`;

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "GET",
        headers: {
          "X-EMA-API-Key": this.apiKey,
          Accept: fmt === "pdf" ? "application/pdf" : "text/plain",
          "User-Agent": this.userAgent,
        },
      });
    } catch (err) {
      const msg = redactSecret(err instanceof Error ? err.message : String(err), this.apiKey);
      throw new EmaApiError(`Network error calling EMA Kurer API: ${msg}`, 0, "NETWORK_ERROR");
    }

    if (!res.ok) {
      await this.throwHttpError(res);
    }

    const arrayBuf = await res.arrayBuffer();
    const data = Buffer.from(arrayBuf);
    if (data.byteLength === 0) {
      throw new EmaApiError("EMA Kurer returned an empty label.", res.status, "EMPTY_LABEL");
    }

    const contentType =
      res.headers.get("content-type") ?? (fmt === "pdf" ? "application/pdf" : "text/plain; charset=utf-8");

    return {
      trackingNumber: tn,
      format: fmt,
      contentType,
      fileName: `label-${tn}.${fmt}`,
      sizeBytes: data.byteLength,
      data,
    };
  }

  /** POST /api/v1/parcels/{trackingNumber}/cancel */
  async cancelShipment(trackingNumber: string, reason?: string): Promise<CancelParcelResponse> {
    const tn = trackingNumber.trim();
    if (!tn) {
      throw new EmaApiError("trackingNumber is required.", 400, "MISSING_FIELDS", "trackingNumber");
    }
    const body = reason && reason.trim() !== "" ? { reason: reason.trim() } : {};
    return this.requestJson<CancelParcelResponse>("POST", `/parcels/${encodeURIComponent(tn)}/cancel`, body);
  }

  /** GET /api/v1/parcels/{trackingNumber}/pod */
  async getProofOfDelivery(trackingNumber: string): Promise<ProofOfDeliveryResponse> {
    const tn = trackingNumber.trim();
    if (!tn) {
      throw new EmaApiError("trackingNumber is required.", 400, "MISSING_FIELDS", "trackingNumber");
    }
    return this.requestJson<ProofOfDeliveryResponse>("GET", `/parcels/${encodeURIComponent(tn)}/pod`);
  }

  private async requestJson<T>(method: string, path: string, body?: Record<string, unknown>): Promise<T> {
    const url = `${this.baseUrl}/api/v1${path}`;
    const headers: Record<string, string> = {
      "X-EMA-API-Key": this.apiKey,
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    let serialized: string | undefined;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      serialized = JSON.stringify(body);
    }

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers,
        body: serialized,
      });
    } catch (err) {
      const msg = redactSecret(err instanceof Error ? err.message : String(err), this.apiKey);
      throw new EmaApiError(`Network error calling EMA Kurer API: ${msg}`, 0, "NETWORK_ERROR");
    }

    if (!res.ok) {
      await this.throwHttpError(res);
    }

    return (await res.json()) as T;
  }

  private async throwHttpError(res: Response): Promise<never> {
    let errorBody: Partial<ApiErrorBody> | null = null;
    try {
      const text = await res.text();
      if (text) {
        errorBody = JSON.parse(text) as Partial<ApiErrorBody>;
      }
    } catch {
      // Non-JSON error body
    }

    const rawMessage = errorBody?.error || `EMA Kurer API error (HTTP ${res.status})`;
    const message = redactSecret(rawMessage, this.apiKey);
    const code = errorBody?.code || `HTTP_${res.status}`;
    const field = errorBody?.field ?? null;
    throw new EmaApiError(message, res.status, code, field);
  }
}
