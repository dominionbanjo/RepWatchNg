import type { GovernmentDataConnector, IngestionConnectorKey } from "@repwatch/shared";
import {
  ApiConnector,
  CsvConnector,
  ExcelConnector,
  PdfConnector,
  WebsiteConnector,
} from "./connectors";
import { BppNocopoConnector, BudgetOfficeConnector } from "./federal-connectors";
import {
  InecNassOfficialsConnector,
  InstitutionsConnector,
  LgaPortalConnector,
  NbsFaacConnector,
  OagfFaacConnector,
} from "./faac-officials-connectors";
import { stateConnectorForDataset } from "./state-connectors";

/** Connector catalogue. Adding a source is a registry entry plus its mapper. */
export const CONNECTORS: Record<IngestionConnectorKey, GovernmentDataConnector> = {
  "bpp-nocopo": new BppNocopoConnector(),
  "budget-office": new BudgetOfficeConnector(),
  "nbs-faac": new NbsFaacConnector(),
  "oagf-faac": new OagfFaacConnector(),
  "lga-portal": new LgaPortalConnector(),
  "inec-nass-officials": new InecNassOfficialsConnector(),
  "institutions": new InstitutionsConnector(),
  // State expansion (Stage 12): one factory instance per dataset kind.
  // The state config resolves per job from the DataSource slug, so a new
  // state is config plus seed rows, never a registry edit per state.
  "state-budget": stateConnectorForDataset("state-budget"),
  "state-contracts": stateConnectorForDataset("state-contracts"),
  "lga-budget": stateConnectorForDataset("lga-budget"),
  "ward-projects": stateConnectorForDataset("ward-projects"),
  "generic-csv": new CsvConnector(),
  "generic-excel": new ExcelConnector(),
  "generic-pdf": new PdfConnector(),
  "generic-api": new ApiConnector(),
  "generic-website": new WebsiteConnector(),
};

export function connectorByKey(key: string): GovernmentDataConnector {
  const connector = (CONNECTORS as Record<string, GovernmentDataConnector>)[key];
  if (!connector) throw new Error(`unknown connector key: ${key}`);
  return connector;
}

export function listConnectors(): Array<{
  connectorKey: string;
  sourceName: string;
  sourceType: string;
  extractionMethod: string;
}> {
  return Object.values(CONNECTORS).map((connector) => ({
    connectorKey: connector.connectorKey,
    sourceName: connector.sourceName,
    sourceType: connector.sourceType,
    extractionMethod: connector.extractionMethod,
  }));
}
