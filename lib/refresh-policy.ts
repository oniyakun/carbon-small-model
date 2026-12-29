export function refreshInterval({
  visible, loaded, waiting, workerOnline, connected,
}: {
  visible: boolean;
  loaded: boolean;
  waiting: boolean;
  workerOnline: boolean;
  connected: boolean;
}) {
  if (!visible) return 0;
  if (!loaded) return 15_000;
  if (waiting) return 8_000;
  if (workerOnline) return 30_000;
  return connected ? 0 : 60_000;
}
