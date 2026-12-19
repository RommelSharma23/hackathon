/**
 * Where to send someone after a file became a job. An auto-approved job has gone on through preview and
 * release, so open the page that shows how far. When the template has auto-approval on but this file did not
 * qualify, say why on the Summary page.
 */
export function afterUploadPath(r: { jobId: string; autoApproved: boolean; autoTried: boolean; autoNote: string }): string {
  if (r.autoApproved) return `/jobs/${r.jobId}/release?notice=${encodeURIComponent(r.autoNote)}`;
  return r.autoTried ? `/jobs/${r.jobId}/summary?auto=${encodeURIComponent(`Not auto-approved: ${r.autoNote}`)}` : `/jobs/${r.jobId}/summary`;
}
