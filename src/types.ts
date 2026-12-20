/**
 * TypeScript types strictly matching EMA Kurer Customer API v1
 * (EMA Kurer Customer API v1 OpenAPI specification).
 */

export type ParcelStatus =
  | "CREATED"
  | "LABEL_GENERATED"
  | "READY_FOR_PICKUP"
  | "PICKED_UP"
  | "ARRIVED_AT_HUB"
  | "HUB_SCANNED"
  | "SORTED_TO_CAGE"
  | "ASSIGNED_TO_ROUTE"
  | "ROUTE_CLOSED"
  | "HANDED_TO_DRIVER"
  | "LOADED_IN_VEHICLE"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "DELIVERY_FAILED"
  | "RETURN_TO_HUB"
  | "RETURNED_TO_SENDER"
  | "READY_FOR_INVOICE"
  | "INVOICED"
  | "CANCELLED";

export type ServiceTypeInput =
  | "SAME_DAY_EVENING"
  | "EVENING"
  | "AFTEN"
  | "AFTENLEVERING"
  | "EXPRESS"
  | "SAME_DAY"
  | "NEXT_DAY"
  | "WITHIN_2_DAYS"
  | "STANDARD";

export type ParcelSource = "api_v1" | "woocommerce" | "shopify";

export type LabelFormat = "pdf" | "zpl";

export interface ApiErrorBody {
  error: string;
  code: string;
  field?: string | null;
}

export interface HealthResponse {
  ok: true;
  version: "v1";
  feature: "CUSTOMER_API_V1";
  test: boolean;
}

export interface CreateParcelRequest {
  orderReference: string;
  recipientName: string;
  deliveryAddress: string;
  deliveryPostal: string;
  recipientPhone?: string;
  recipientEmail?: string;
  deliveryAddress2?: string;
  careOf?: string;
  recipientCompany?: string;
  deliveryCity?: string;
  serviceType?: ServiceTypeInput;
  source?: ParcelSource;
  weightKg?: number;
  codAmountDkk?: number;
}

export interface ParcelSummary {
  id: string;
  trackingNumber: string;
  status: ParcelStatus;
  trackingUrl: string | null;
  test: boolean;
}

export interface AddressWarning {
  field: "deliveryAddress";
  code: "ADDRESS_MATCH_UNCERTAIN";
  message: string;
}

export interface CreateParcelResponse {
  duplicate: boolean;
  parcel: ParcelSummary;
  warning: AddressWarning | null;
}

export interface ParcelListResponse {
  parcels: ParcelSummary[];
}

export interface TimelineEvent {
  status: ParcelStatus;
  statusLabel?: string;
  at: string;
  note?: string | null;
}

export interface ParcelStatusResponse {
  trackingNumber: string;
  status: ParcelStatus;
  statusLabel?: string;
  trackingUrl: string | null;
  orderReference?: string | null;
  test: boolean;
  serviceType?: string;
  recipientName: string;
  recipientCompany?: string | null;
  careOf?: string | null;
  deliveryAddress?: string;
  deliveryAddress2?: string | null;
  deliveryCity: string;
  deliveryPostal: string;
  timeline: TimelineEvent[];
}

export interface LabelResponse {
  trackingNumber: string;
  format: LabelFormat;
  contentType: string;
  fileName: string;
  sizeBytes: number;
  data: Buffer;
}

export interface CancelParcelResponse {
  cancelled: true;
  alreadyCancelled: boolean;
  parcel: ParcelSummary;
}

export interface ProofOfDeliveryResponse {
  trackingNumber: string;
  test: boolean;
  deliveredAt?: string | null;
  recipientName?: string | null;
  deliveryNote?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  photoUrl?: string | null;
  signatureUrl?: string | null;
}

export interface CoverageCheckResult {
  eligible: boolean;
  normalizedPostal: string | null;
  deliveryWindow: string | null;
  reason: string;
}
