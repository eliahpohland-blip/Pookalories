import { Capacitor } from '@capacitor/core';
import { Health } from '@capgo/capacitor-health';

export type HealthConnectResult = { available: boolean; steps: number; source: string };

export async function readHealthConnectSteps(date: string): Promise<HealthConnectResult> {
  if (!Capacitor.isNativePlatform()) {
    return { available: false, steps: 0, source: 'Nur in der Android-App verfügbar' };
  }
  const availability = await Health.isAvailable();
  if (!availability.available) {
    return { available: false, steps: 0, source: availability.reason || 'Health Connect ist nicht verfügbar' };
  }
  let authorization = await Health.checkAuthorization({ read: ['steps'] });
  if (!authorization.readAuthorized.includes('steps')) authorization = await Health.requestAuthorization({ read: ['steps'] });
  if (!authorization.readAuthorized.includes('steps')) {
    throw new Error('Der Zugriff auf Schritte wurde nicht freigegeben. Du kannst die Berechtigung in Health Connect jederzeit ändern.');
  }
  const start = new Date(`${date}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const result = await Health.queryAggregated({ dataType: 'steps', startDate: start.toISOString(), endDate: end.toISOString(), bucket: 'day', aggregation: 'sum' });
  const steps = Math.round(result.samples.reduce((sum, item) => sum + Math.max(0, Number(item.value) || 0), 0));
  return { available: true, steps, source: 'Health Connect (aggregierte Schritte)' };
}

export async function openHealthConnectSettings(): Promise<void> {
  if (Capacitor.isNativePlatform()) await Health.openHealthConnectSettings();
}
