import { z } from 'zod';
import {createAnimalSchema} from '../animals/animals.schemas.js';

const note = z.string().trim().max(500).nullable().optional();
export const idSchema = z.object({ id: z.uuid() });
export const finishHeatSchema=z.object({endsOn:z.iso.date()});
export const createHeatSchema = z.object({
  cowId: z.uuid(), bullId: z.uuid().nullable().optional(),
  startsOn: z.iso.date(), endsOn: z.iso.date().nullable().optional(),
  isFalse: z.boolean().default(false), notes: note,
  trueHeatId:z.union([z.uuid(),z.literal('NEW')]).optional(),
}).refine((value) => !value.endsOn || value.endsOn >= value.startsOn,
  'La fecha final del celo no puede preceder a la inicial.');

export const createPregnancySchema = z.object({
  cowId: z.uuid(), heatId: z.uuid().nullable().optional(),
  serviceId: z.uuid().nullable().optional(),
  useLastHeat:z.boolean().optional(),
  fatherId: z.uuid().nullable().optional(), externalFather: z.string().trim().min(1).max(240).nullable().optional(),
  conceptionMethod: z.enum(['NATURAL','INSEMINATION','EMBRYO_TRANSFER','UNKNOWN']),
  confirmationMethod: z.enum(['PALPATION','ULTRASOUND','BLOOD_TEST','OBSERVATION','OTHER']),
  confirmedOn: z.iso.date(), gestationDays: z.number().int().min(0).max(400).nullable().optional(),
  notes: note,
}).refine((value) => !(value.fatherId && value.externalFather),
  'Selecciona un padre registrado o escribe uno externo.');

export const createServiceSchema = z.object({
  cowId: z.uuid(), heatId: z.uuid().nullable().optional(),
  fatherId: z.uuid().nullable().optional(),
  externalFather: z.string().trim().min(1).max(240).nullable().optional(),
  donorId: z.uuid().nullable().optional(),
  externalDonor: z.string().trim().min(1).max(240).nullable().optional(),
  kind: z.enum(['INSEMINATION','EMBRYO_TRANSFER']), occurredOn: z.iso.date(),
  materialCode: z.string().trim().max(160).nullable().optional(),
  quality: z.string().trim().max(120).nullable().optional(),
  technician: z.string().trim().max(160).nullable().optional(),
  supplier: z.string().trim().max(160).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
}).superRefine((value, ctx) => {
  if (value.fatherId && value.externalFather) ctx.addIssue({ code: 'custom', path: ['externalFather'],
    message: 'Selecciona un padre registrado o uno externo.' });
  if (value.donorId && value.externalDonor) ctx.addIssue({ code: 'custom', path: ['externalDonor'],
    message: 'Selecciona una donante registrada o una externa.' });
  if (value.kind === 'INSEMINATION' && (value.donorId || value.externalDonor))
    ctx.addIssue({ code: 'custom', path: ['donorId'], message: 'La donante requiere transferencia de embriones.' });
});

const outcome = {
  entryMode: z.enum(['TRACKED','DIRECT','HISTORICAL']).optional(),
  pregnancyId: z.uuid().optional(),
  cowId: z.uuid().optional(),
  occurredOn: z.iso.date(),
};
function validSource(v: {entryMode?: string | undefined; pregnancyId?: string | undefined; cowId?: string | undefined}) {
  return (v.entryMode ?? 'TRACKED') === 'TRACKED'
    ? Boolean(v.pregnancyId && !v.cowId) : Boolean(v.cowId && !v.pregnancyId);
}
const sourceMessage = 'Selecciona una preñez o indica la hembra para un registro sin preñez.';
export const createBirthSchema = z.object({
  ...outcome,
  kind:z.enum(['NORMAL','ASSISTED','CAESAREAN','UNKNOWN']).optional(),
  existingCalfIds: z.array(z.uuid()).max(8).refine(ids=>new Set(ids).size===ids.length).optional(),
  calves:z.array(z.object({name:createAnimalSchema.shape.name,sex:createAnimalSchema.shape.sex,
    earTagCode:createAnimalSchema.shape.earTagCode,description:createAnimalSchema.shape.description,
    groupId:z.uuid(),initialWeight:createAnimalSchema.shape.initialWeight,
    initialWeightUnitCode:createAnimalSchema.shape.initialWeightUnitCode,breedIds:createAnimalSchema.shape.breedIds,
    colorIds:createAnimalSchema.shape.colorIds,owners:createAnimalSchema.shape.owners,
    birthCondition:z.enum(['ALIVE','WEAK','UNKNOWN']).optional()})
    .refine(v=>(v.initialWeight===undefined)===(v.initialWeightUnitCode===undefined),
      'Indica juntos el peso y su unidad.')).max(8),
  stillbornCount: z.number().int().min(0).max(8),
  notes: z.string().trim().max(5000).nullable().optional(),
}).refine((value) => value.calves.length + (value.existingCalfIds?.length ?? 0) + value.stillbornCount > 0
  && value.calves.length + (value.existingCalfIds?.length ?? 0) + value.stillbornCount <= 8,
  'El parto debe registrar entre una y ocho crías.').refine(validSource,sourceMessage);

export const createLossSchema = z.object({
  ...outcome,
  approximateDate: z.boolean().optional(),
  cause: z.string().trim().min(1).max(240).nullable().optional(),
  estimatedMonths: z.number().min(0).max(10).nullable().optional(),
  notes: z.string().trim().min(1).max(5000),
}).refine(validSource,sourceMessage);

export const reproductionSettingSchema = z.object({
  daysAfterBirthHeat: z.number().int().min(0).max(365),
  daysAfterBirthPregnancy: z.number().int().min(0).max(365),
  daysAfterLossHeat: z.number().int().min(0).max(365),
  daysAfterLossPregnancy: z.number().int().min(0).max(365),
  minimumCowMonths: z.number().int().min(0).max(120),
  minimumBullMonths: z.number().int().min(0).max(120),
  allowSecondHeat: z.boolean(),
  allowFalseHeatInPregnancy: z.boolean(),
  useLastValidHeat: z.boolean(),
  maxMilkingDays: z.number().int().min(1).max(730),
});

export type HeatInput = z.infer<typeof createHeatSchema>;
export type PregnancyInput = z.infer<typeof createPregnancySchema>;
export type ServiceInput = z.infer<typeof createServiceSchema>;
export type BirthInput = z.infer<typeof createBirthSchema>;
export type LossInput = z.infer<typeof createLossSchema>;
export type ReproductionSettingInput = z.infer<typeof reproductionSettingSchema>;
