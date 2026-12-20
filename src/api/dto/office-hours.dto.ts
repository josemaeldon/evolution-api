import type { OfficeDay } from '@api/services/office-hours.service';

export class OfficeHoursDto {
  enabled: boolean;
  timezone: string;
  schedule: OfficeDay[];
  message: string;
  responseMode?: 'message' | 'flow';
  flowId?: string | null;
}
