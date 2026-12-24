export type SweepResult = {
  affected: number;
  errors: unknown[];
};

export async function sweepAll<T>(
  items: T[],
  sweep: (item: T) => Promise<boolean>,
): Promise<SweepResult> {
  const outcomes = await Promise.allSettled(items.map(sweep));
  return {
    affected: outcomes.filter(
      (outcome) => outcome.status === 'fulfilled' && outcome.value,
    ).length,
    errors: outcomes.flatMap((outcome) =>
      outcome.status === 'rejected' ? [outcome.reason] : [],
    ),
  };
}
