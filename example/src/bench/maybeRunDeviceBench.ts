import { RUN_DEVICE_BENCH } from './enabled';

export async function maybeRunDeviceBench(): Promise<void> {
  if (!RUN_DEVICE_BENCH) return;
  const { runDeviceBench } = await import('./runDeviceBench');
  await runDeviceBench();
}
