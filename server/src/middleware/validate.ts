import { z } from 'zod';

export const nearbyQuerySchema = z.object({
  lat: z.coerce.number().min(32.0).max(34.0),
  lng: z.coerce.number().min(74.0).max(76.0),
  radius_km: z.coerce.number().min(0.1).max(100).default(5),
  category: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const reportItemSchema = z.object({
  id: z.string().max(120).optional(),
  report_type: z.enum([
    'bus_stop_availability',
    'transport_disruption',
    'fare_alert',
    'hospital_info',
    'wifi_status',
    'sim_store_status',
    'map_correction',
  ]),
  target_id: z.string().min(1).max(120),
  status_value: z.string().min(1).max(80),
  note: z.string().max(280).optional(),
  latitude: z.number().min(32.0).max(34.0).nullable().optional(),
  longitude: z.number().min(74.0).max(76.0).nullable().optional(),
  created_at: z.string().optional(),
});

export const reportBatchSchema = z.union([
  reportItemSchema,
  z.array(reportItemSchema).min(1).max(200),
  z.object({ reports: z.array(reportItemSchema).min(1).max(200) }),
]);
