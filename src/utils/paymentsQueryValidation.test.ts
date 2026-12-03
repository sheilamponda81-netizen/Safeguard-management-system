import { describe, it, expect } from 'vitest';
import { paymentsResultsMatchQuery, PaymentsQueryParams } from './paymentsQueryValidation';

const baseParams: PaymentsQueryParams = {
  month: '2026-12',
  filterStatus: 'all',
  filterRegion: 'all',
  filterCompany: '',
  filterWorkstation: '',
  filterPayPoint: 'all',
  search: '',
};

describe('paymentsResultsMatchQuery', () => {
  it('never matches before any fetch has ever succeeded (null snapshot)', () => {
    expect(paymentsResultsMatchQuery(null, baseParams)).toBe(false);
  });

  it('matches when every field is identical', () => {
    expect(paymentsResultsMatchQuery({ ...baseParams }, { ...baseParams })).toBe(true);
  });

  it('a changed month (e.g. navigating away and back) is a mismatch, even if nothing else changed', () => {
    const current = { ...baseParams, month: '2026-11' };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });

  it('a changed region filter is a mismatch', () => {
    const current = { ...baseParams, filterRegion: 'region-2' };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });

  it('a changed company filter is a mismatch', () => {
    const current = { ...baseParams, filterCompany: 'ACME' };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });

  it('a changed workstation filter is a mismatch', () => {
    const current = { ...baseParams, filterWorkstation: 'GATE2' };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });

  it('a changed pay point filter is a mismatch', () => {
    const current = { ...baseParams, filterPayPoint: 'airtel_money' };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });

  it('a changed status filter is a mismatch', () => {
    const current = { ...baseParams, filterStatus: 'pending' };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });

  it('a changed search term is a mismatch', () => {
    const current = { ...baseParams, search: 'john' };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });

  it('every field changing at once is still correctly a mismatch', () => {
    const current: PaymentsQueryParams = {
      month: '2026-11',
      filterStatus: 'paid',
      filterRegion: 'region-9',
      filterCompany: 'OTHERCO',
      filterWorkstation: 'GATE9',
      filterPayPoint: 'tnm_mpamba',
      search: 'jane',
    };
    expect(paymentsResultsMatchQuery(baseParams, current)).toBe(false);
  });
});
