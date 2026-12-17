export const opportunities = [
  {
    id: 'SYN-001',
    title: 'Cold-chain shipment exception alerts',
    segment: 'Regional food distributors',
    score: 84,
    rationale: 'A narrowly scoped pilot can measure whether earlier alerts reduce discarded shipments.',
    nextAction: 'Test alert timing against a fabricated set of 40 temperature excursions.',
    evidence: [{ kind: 'synthetic-observation', detail: '12 of 40 simulated excursions crossed the intervention threshold before delivery.' }],
    risks: ['Sensor latency', 'Seasonal baseline drift'],
  },
  {
    id: 'SYN-002',
    title: 'Repair parts demand forecasting',
    segment: 'Independent equipment repair shops',
    score: 71,
    rationale: 'Common spare parts are a tractable starting point for a stocking experiment.',
    nextAction: 'Compare a rolling forecast with a reorder-point policy using generated repair orders.',
    evidence: [{ kind: 'synthetic-observation', detail: 'In the generated data, 8 categories account for 64% of part requests.' }],
    risks: ['Sparse demand', 'Supplier lead-time variation'],
  },
];

export const routes = {
  '/research/opportunities': { price: '0.02', description: 'Aren opportunity brief', opportunities },
  '/research/priority': {
    price: '0.04',
    description: 'Aren priority opportunity brief',
    opportunities: opportunities.slice(0, 1),
  },
};

export type ResearchPath = keyof typeof routes;

export function isResearchPath(path: string): path is ResearchPath {
  return Object.hasOwn(routes, path);
}
