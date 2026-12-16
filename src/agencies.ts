/**
 * Agency adapters. The core of the system is agency-agnostic; each agency
 * contributes its feed URLs (and later, any auth or quirks) here. Capital Metro
 * is the first adapter; DART and others slot in without touching the core.
 */
export interface AgencyAdapter {
  key: string;
  /** GTFS static schedule zip (agencies, routes, stops, trips, stop_times). */
  gtfsStaticUrl: string;
  /** GTFS-Realtime VehiclePositions feed (binary protobuf, no key for CapMetro). */
  vehiclePositionsUrl: string;
}

const ADAPTERS: Record<string, AgencyAdapter> = {
  capmetro: {
    key: "capmetro",
    // data.texas.gov "capmetro.zip"; 303-redirects to signed S3, so follow redirects.
    gtfsStaticUrl: "https://data.texas.gov/download/r4v4-vz24/application/zip",
    vehiclePositionsUrl: "https://data.texas.gov/download/eiei-9rpf/application%2Foctet-stream",
  },
};

export function getAdapter(key: string): AgencyAdapter {
  const adapter = ADAPTERS[key];
  if (!adapter) {
    throw new Error(`Unknown agency adapter "${key}". Known: ${Object.keys(ADAPTERS).join(", ")}`);
  }
  return adapter;
}
