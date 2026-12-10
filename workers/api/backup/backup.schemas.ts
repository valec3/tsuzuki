import { z } from 'zod';
import { CreateItemSchema } from '../items/items.schemas';

export const BackupItemSchema = CreateItemSchema.extend({
  id: z.string().min(1).optional(),
  user_id: z.string().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export const BackupHistorySchema = z.object({
  id: z.string().min(1).optional(),
  item_id: z.string().min(1),
  from_chapter: z.number().int().min(0),
  to_chapter: z.number().int().min(0),
  changed_at: z.string().optional(),
});

export const ImportBackupSchema = z.object({
  version: z.literal(1),
  exported_at: z.string().optional(),
  items: z.array(BackupItemSchema),
  progress_history: z.array(BackupHistorySchema).default([]),
});

export type ImportBackupInput = z.infer<typeof ImportBackupSchema>;
