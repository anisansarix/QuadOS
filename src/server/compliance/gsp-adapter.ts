import { ConflictError } from "@/server/http/errors";

export interface GspComplianceProvider {
  readonly providerName: string;
  readonly isLiveConfigured: boolean;
  generateIrn(payload: Record<string, unknown>): Promise<never>;
  cancelIrn(params: {
    irn: string;
    cancelReasonCode: string;
    cancelRemarks: string;
  }): Promise<never>;
  generateEwayBill(payload: Record<string, unknown>): Promise<never>;
  cancelEwayBill(params: {
    ewayBillNumber: string;
    cancelReasonCode: string;
    cancelRemarks: string;
  }): Promise<never>;
}

const NOT_CONFIGURED_MESSAGE =
  "GSP_PROVIDER_NOT_CONFIGURED: Live NIC IRP / E-Way Bill submission requires authorized GSP/ASP partner credentials. Download the NIC Schema v1.1 JSON and record the official acknowledgement after portal submission.";

export class UnconfiguredGspAdapter implements GspComplianceProvider {
  public readonly providerName = "NONE";
  public readonly isLiveConfigured = false;

  async generateIrn(): Promise<never> {
    throw new ConflictError(NOT_CONFIGURED_MESSAGE);
  }

  async cancelIrn(): Promise<never> {
    throw new ConflictError(NOT_CONFIGURED_MESSAGE);
  }

  async generateEwayBill(): Promise<never> {
    throw new ConflictError(NOT_CONFIGURED_MESSAGE);
  }

  async cancelEwayBill(): Promise<never> {
    throw new ConflictError(NOT_CONFIGURED_MESSAGE);
  }
}

const defaultGspProvider: GspComplianceProvider = new UnconfiguredGspAdapter();

export function getGspComplianceProvider(): GspComplianceProvider {
  return defaultGspProvider;
}
