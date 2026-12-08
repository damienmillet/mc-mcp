import * as store from "../../../src/store.js";

export async function GET() {
  const versions = store.listVersionIds();
  return Response.json({
    ok: true,
    versions,
    latest: store.getLatestReleaseId(),
    dataStatus: store.getDataStatus(),
  });
}
