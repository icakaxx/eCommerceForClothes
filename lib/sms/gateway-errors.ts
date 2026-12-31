/** SMS Gateway Android / similar: device outbound queue is full. */
export function isGatewayQueueFull(error?: string | null): boolean {
  if (!error) return false;
  return /queue limit|sending queue|limit exceeded/i.test(error);
}

export const GATEWAY_QUEUE_RETRY_MS = 5 * 60 * 1000;