import { JSONSchema7 } from 'json-schema';

export const officeHoursSchema: JSONSchema7 = {
  type: 'object',
  additionalProperties: false,
  properties: {
    enabled: { type: 'boolean' },
    timezone: { type: 'string', minLength: 1, maxLength: 100 },
    message: { type: 'string', maxLength: 4000 },
    responseMode: { type: 'string', enum: ['message', 'flow'] },
    flowId: { type: ['string', 'null'], maxLength: 100 },
    exceptions: {
      type: 'array',
      maxItems: 100,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['from', 'to', 'label'],
        properties: {
          from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          label: { type: 'string', maxLength: 100 },
        },
      },
    },
    schedule: {
      type: 'array',
      maxItems: 7,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          day: { type: 'integer', minimum: 0, maximum: 6 },
          periods: {
            type: 'array',
            maxItems: 12,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                start: { type: 'string' },
                end: { type: 'string' },
              },
              required: ['start', 'end'],
            },
          },
        },
        required: ['day', 'periods'],
      },
    },
  },
  required: ['enabled', 'timezone', 'schedule', 'message'],
};
