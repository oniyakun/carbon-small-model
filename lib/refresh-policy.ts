export function refreshInterval({
  visible, loaded, waiting, workerOnline, connected,
}: {
  visible: boolean;
  loaded: boolean;
  waiting: boolean;
  workerOnline: boolean;
  connected: boolean;
}) {
  if (!visible) return workerOnline && loaded && !connected ? 20_000 : 0;
  if (!loaded) return 15_000;
  if (workerOnline) return 30_000;
  if (waiting && !connected) return 30_000;
  return connected ? 0 : 60_000;
}
