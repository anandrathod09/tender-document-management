import { z } from 'zod'

/**
 * Why a bid was lost. Asked for when a tender moves into a "lost" stage, so
 * reports can show the main reasons and who wins against the company.
 */
export const LOSS_REASONS = [
  'price',
  'technical',
  'eligibility',
  'documents',
  'cancelled',
  'other',
] as const
export type LossReason = (typeof LOSS_REASONS)[number]

export const LOSS_REASON_LABELS: Record<LossReason, string> = {
  price: 'Price too high (not L1)',
  technical: 'Technically not qualified',
  eligibility: 'Did not meet eligibility (turnover, experience)',
  documents: 'Documents missing or rejected',
  cancelled: 'Tender cancelled by the buyer',
  other: 'Other',
}

const amount = z.number().nonnegative().max(1e13)
const winner = z.string().trim().max(200)

/** The result details of a lost bid. Winner and prices are often known only later. */
export const lossDetailsSchema = z.object({
  lossReason: z.enum(LOSS_REASONS, 'Choose why the bid was lost'),
  winnerName: winner.nullable().optional(),
  winningAmount: amount.nullable().optional(),
  ourBidAmount: amount.nullable().optional(),
})
export type LossDetailsInput = z.infer<typeof lossDetailsSchema>

/** Sent with a move into a "lost" stage; the reason is required there. */
export const moveLossFields = {
  lossReason: z.enum(LOSS_REASONS).optional(),
  winnerName: winner.optional(),
  winningAmount: amount.optional(),
  ourBidAmount: amount.optional(),
}

export interface LossDetails {
  lossReason: LossReason | null
  winnerName: string | null
  winningAmount: number | null
  ourBidAmount: number | null
}

/** Lost bids in a report period, by reason and by the company that won. */
export interface LossBreakdown {
  total: number
  byReason: { reason: LossReason | null; count: number; value: number }[]
  /** Companies that won against us, most wins first. */
  competitors: {
    name: string
    wins: number
    /** Sum of their winning prices, where known. */
    value: number
    /**
     * How much higher our price was than theirs on average (0.12 = 12%), for
     * bids where both prices are known; null when none are.
     */
    priceGap: number | null
  }[]
  /** Lost bids with no winner entered. */
  winnerUnknown: number
}
