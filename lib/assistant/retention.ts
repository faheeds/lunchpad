/** Assistant questions are kept for 180 days, then deleted. */
export const ASSISTANT_RETENTION_DAYS = 180;

export function retentionCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - ASSISTANT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}
