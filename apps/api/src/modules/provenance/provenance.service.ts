import { Injectable } from "@nestjs/common";
import {
  assertVerificationActor,
  buildCorrectionHistory,
  buildVerificationChangeHistory,
  contentHashForPayload,
  serializePublicProvenance,
  sha256Hex,
  type CorrectionInput,
  type ProvenanceRecordLike,
  type ProvenanceSourceAttribution,
  type TransformationHistoryData,
  type VerificationStatusValue,
} from "./provenance";

/**
 * Provenance write and read helpers for ingestion, admin and correction
 * paths. Originals (source snapshots and source records) are create-and-read
 * only here: this service intentionally exposes no update or delete method
 * for them, and applying a correction never writes to a source record.
 */
@Injectable()
export class ProvenanceService {
  serializePublic(record: ProvenanceRecordLike, source?: ProvenanceSourceAttribution | null) {
    return serializePublicProvenance(record, source);
  }

  assertVerifiedActor(
    status: VerificationStatusValue,
    verifiedById?: string | null,
    verifiedAt?: Date | string | null,
  ): void {
    assertVerificationActor(status, verifiedById, verifiedAt);
  }

  correction(input: CorrectionInput): TransformationHistoryData {
    return buildCorrectionHistory(input);
  }

  verificationChange(
    input: Omit<CorrectionInput, "fieldName" | "newValue"> & { newStatus: VerificationStatusValue },
  ): TransformationHistoryData {
    return buildVerificationChangeHistory(input);
  }

  hashPayload(payload: unknown): string {
    return contentHashForPayload(payload);
  }

  hashBytes(data: string | Buffer): string {
    return sha256Hex(data);
  }
}
