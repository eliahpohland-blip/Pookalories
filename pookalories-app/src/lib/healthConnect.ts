import { Capacitor } from '@capacitor/core';
import { Health } from '@capgo/capacitor-health';

export type HealthConnectResult = { available: boolean; steps: number; source: string };

export async function readHealthConnectSteps(date: string): Promise<HealthConnectResult> {
  const platform = Capacitor.getPlatform();
  if (!Capacitor.isNativePlatform()) {
    return { available: false, steps: 0, source: 'Nur in der nativen App verfügbar' };
  }
  const provider = platform === 'ios' ? 'Apple Health' : 'Health Connect';
  const availability = await Health.isAvailable();
  if (!availability.available) {
    return { available: false, steps: 0, source: availability.reason || provider + ' ist nicht verfügbar' };
  }
  let authorization = await Health.checkAuthorization({ read: ['steps'] });
  if (!authorization.readAuthorized.includes('steps')) authorization = await Health.requestAuthorization({ read: ['steps'] });
  if (!authorization.readAuthorized.includes('steps')) {
    throw new Error('Der Zugriff auf Schritte wurde nicht freigegeben. Bitte erlaube Pookalories den Schrittzugriff in ' + provider + '.');
  }
  const start = new Date(`${date}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const result = await Health.readSamples({ dataType: 'steps', startDate: start.toISOString(), endDate: end.toISOString(), limit: 10000 });
  const steps = Math.round(result.samples.reduce((total, sample) => total + Math.max(0, Number(sample.value) || 0), 0));
  return { available: true, steps, source: provider + ' (Schritte)' };
}
