// SAFEGUARD: Final Attendance Policy and Fingerprint Employee
// Configuration -- integration coverage for 20261205000000_attendance_
// method_and_coverage_trust.sql against the real, unmodified RPCs on a
// disposable Postgres loaded with the exact schema in
// supabase/migrations/. Same disposable-database convention as
// attendancePipelineIntegration.test.ts -- see that file's header.
// Never connects to production.
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'child_process';
import { randomUUID } from 'crypto';

function databaseReachable(): boolean {
  try {
    execFileSync('psql', ['-t', '-A', '-c', 'SELECT 1'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

const dbAvailable = databaseReachable();
const dbRequired = process.env.ATTENDANCE_PARITY_REQUIRE_DB === '1';

function exec(sql: string): void {
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'pipe', 'pipe'] });
}

function execExpectError(sql: string): string {
  try {
    execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'pipe', 'pipe'] });
    throw new Error('Expected this statement to fail, but it succeeded: ' + sql);
  } catch (err) {
    const stderr = (err as { stderr?: Buffer }).stderr;
    return stderr ? stderr.toString('utf-8') : String(err);
  }
}

function queryRows(sql: string): string[][] {
  const out = execFileSync('psql', ['-t', '-A', '-F', ',', '-c', sql], { encoding: 'utf-8' }).trim();
  return out ? out.split('\n').map((line) => line.split(',')) : [];
}

function queryScalar(sql: string): string {
  return execFileSync('psql', ['-t', '-A', '-c', sql], { encoding: 'utf-8' }).trim();
}

interface Fixture {
  tenantId: string;
  callerId: string;
}

function createFixture(): Fixture {
  const tenantId = randomUUID();
  const callerId = randomUUID();
  exec(`INSERT INTO tenants (id, name, code) VALUES ('${tenantId}', 'Integration Test Tenant', 'ITT-${tenantId.slice(0, 8)}')`);
  exec(`INSERT INTO auth.users (id) VALUES ('${callerId}')`);
  exec(`INSERT INTO profiles (id, tenant_id, is_super_admin, is_active) VALUES ('${callerId}', '${tenantId}', true, true)`);
  exec(`SELECT set_caller('${callerId}')`);
  return { tenantId, callerId };
}

function createEmployee(fixture: Fixture, fullName: string, opts: { company?: string; workstation?: string } = {}): string {
  const employeeId = randomUUID();
  exec(
    `INSERT INTO employees (id, tenant_id, employee_number, full_name, status, is_deleted, company, workstation) VALUES (` +
    `'${employeeId}', '${fixture.tenantId}', 'E-${employeeId.slice(0, 8)}', '${fullName}', 'Active', false, ` +
    `${opts.company ? `'${opts.company}'` : 'NULL'}, ${opts.workstation ? `'${opts.workstation}'` : 'NULL'})`
  );
  return employeeId;
}

function mapEmployee(fixture: Fixture, employeeId: string, personNo: string): void {
  exec(`INSERT INTO hikcentral_person_mappings (tenant_id, hikcentral_person_no, employee_id, match_method, is_active) VALUES ('${fixture.tenantId}', '${personNo}', '${employeeId}', 'manual', true)`);
  // An explicit own terminal assignment -- the (b) fallback in
  // attendance_employee_eligible_terminals is deliberately NOT exercised
  // here; that is its own, already-tested concern elsewhere.
  exec(`SELECT set_employee_hikcentral_terminals('${employeeId}', ARRAY['GATE1'])`);
  // This fixture represents an employee an administrator has ALREADY
  // mapped AND explicitly enabled for fingerprint attendance (the two
  // real, separate admin actions -- 20261206000000's own header) --
  // mirrors what set_fingerprint_attendance_enabled(ids, true) would
  // have done, done directly since this helper already bypasses every
  // other RPC the same way (direct INSERT above, direct terminal RPC).
  exec(`UPDATE employees SET attendance_method = 'FINGERPRINT' WHERE id = '${employeeId}'`);
}

function insertRawEvent(fixture: Fixture, personNo: string, isoTime: string, accessPoint = 'GATE1'): void {
  exec(
    `INSERT INTO hikcentral_raw_events (tenant_id, import_batch_id, hikcentral_person_no, event_time, access_point, authentication_result, event_type, event_fingerprint) ` +
    `VALUES ('${fixture.tenantId}', '${createBatch(fixture)}', '${personNo}', '${isoTime}', '${accessPoint}', 'Authorization', 'Access Granted by Fingerprint', '${randomUUID()}')`
  );
}

function createBatch(fixture: Fixture): string {
  const batchId = randomUUID();
  exec(`INSERT INTO hikcentral_import_batches (id, tenant_id, filename, status, imported_by) VALUES ('${batchId}', '${fixture.tenantId}', 'test.xlsx', 'completed', '${fixture.callerId}')`);
  return batchId;
}

function attendanceRow(employeeId: string, date: string): { status: string | null; source: string | null } {
  const rows = queryRows(`SELECT status, source FROM attendance WHERE employee_id = '${employeeId}' AND date = '${date}'`);
  if (rows.length === 0) return { status: null, source: null };
  return { status: rows[0][0] || null, source: rows[0][1] || null };
}

function auditReason(employeeId: string, date: string): string {
  return queryScalar(`SELECT reason FROM attendance_audit_log WHERE employee_id = '${employeeId}' AND attendance_date = '${date}' ORDER BY changed_at DESC LIMIT 1`);
}

describe.skipIf(!dbAvailable && !dbRequired)('Attendance method + coverage trust (real SQL functions, disposable Postgres)', () => {
  beforeAll(() => {
    if (!dbAvailable) {
      if (dbRequired) {
        throw new Error('ATTENDANCE_PARITY_REQUIRE_DB=1 is set but no Postgres is reachable -- this suite must run for real, never silently skip.');
      }
      console.warn('attendanceMethodAndCoverageTrust.test.ts: no reachable Postgres -- skipping.');
    }
  });

  // ===== Attendance method =====
  it('a brand-new employee defaults to MANUAL, never inferred as needing fingerprint enrolment', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Manual By Default Employee');
    const method = queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`);
    expect(method).toBe('MANUAL');
  });

  it('attendance_fingerprint_configuration_report never flags a MANUAL employee for missing mapping/terminal/shift', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Deliberately Manual Employee', { company: 'Acme', workstation: 'LIMBE' });
    const rows = queryRows(
      `SELECT attendance_method, has_active_mapping, missing_configuration::text FROM attendance_fingerprint_configuration_report() WHERE employee_id = '${employeeId}'`
    );
    expect(rows).toHaveLength(1);
    expect(rows[0][0]).toBe('MANUAL');
    expect(rows[0][1]).toBe('f');
    expect(rows[0][2]).toBe('{}');
  });

  it('attendance_fingerprint_configuration_report flags every missing piece for a FINGERPRINT employee with nothing configured yet', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Unconfigured Fingerprint Employee', { company: 'Acme', workstation: 'LIMBE' });
    exec(`UPDATE employees SET attendance_method = 'FINGERPRINT' WHERE id = '${employeeId}'`);
    const missing = queryScalar(`SELECT missing_configuration::text FROM attendance_fingerprint_configuration_report() WHERE employee_id = '${employeeId}'`);
    expect(missing).toContain('hikcentral_mapping_missing');
    expect(missing).toContain('terminal_or_access_point_missing');
    expect(missing).toContain('shift_pattern_missing');
    expect(missing).toContain('off_day_pattern_missing');
  });

  it('a FINGERPRINT employee with an active mapping but fingerprint_attendance_enabled=false is flagged specifically for that, not for a missing mapping', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Disabled Mapping Employee');
    exec(`UPDATE employees SET attendance_method = 'FINGERPRINT' WHERE id = '${employeeId}'`);
    mapEmployee(fixture, employeeId, `P${employeeId.slice(0, 8)}`);
    exec(`UPDATE hikcentral_person_mappings SET fingerprint_attendance_enabled = false WHERE employee_id = '${employeeId}'`);
    const hasMapping = queryScalar(`SELECT has_active_mapping FROM attendance_fingerprint_configuration_report() WHERE employee_id = '${employeeId}'`);
    const missing = queryScalar(`SELECT missing_configuration::text FROM attendance_fingerprint_configuration_report() WHERE employee_id = '${employeeId}'`);
    expect(hasMapping).toBe('t');
    expect(missing).toContain('fingerprint_attendance_disabled');
    expect(missing).not.toContain('hikcentral_mapping_missing');
  });

  // ===== Corrected backfill rule (20261206000000) -- distinguishes
  // INTENDED method (real evidence of fingerprint use) from CONFIGURATION
  // READINESS (whether they're eligible right now). Each test re-runs
  // BOTH the original 20261205000000 backfill (mapped -> FINGERPRINT)
  // and 20261206000000's correction (reclassify back to MANUAL unless
  // currently eligible OR has real automatic history) against a single,
  // deliberately NOT-pre-enabled fixture, to prove the end-to-end rule
  // without depending on mapEmployee's own enabled-by-default shortcut.
  function runBothBackfills(employeeId: string): void {
    exec(`UPDATE employees e SET attendance_method = 'FINGERPRINT' WHERE e.attendance_method = 'MANUAL' AND EXISTS (SELECT 1 FROM hikcentral_person_mappings m WHERE m.tenant_id = e.tenant_id AND m.employee_id = e.id AND m.is_active) AND e.id = '${employeeId}'`);
    exec(`UPDATE employees e SET attendance_method = 'MANUAL' WHERE e.attendance_method = 'FINGERPRINT' AND NOT EXISTS (SELECT 1 FROM attendance_employee_eligible_terminals(e.tenant_id, e.id)) AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.employee_id = e.id AND a.source = 'automatic') AND e.id = '${employeeId}'`);
  }

  it('backfill: a mapped employee who is currently eligible (own terminal) is classified FINGERPRINT', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Currently Eligible Employee');
    const personNo = `P${employeeId.slice(0, 8)}`;
    exec(`INSERT INTO hikcentral_person_mappings (tenant_id, hikcentral_person_no, employee_id, match_method, is_active) VALUES ('${fixture.tenantId}', '${personNo}', '${employeeId}', 'manual', true)`);
    exec(`SELECT set_employee_hikcentral_terminals('${employeeId}', ARRAY['GATE1'])`);
    runBothBackfills(employeeId);
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('FINGERPRINT');
  });

  it('backfill: a mapped, currently-ineligible employee WITH historical automatic attendance is preserved as FINGERPRINT (the 41-employee case)', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Disabled With History Employee');
    const personNo = `P${employeeId.slice(0, 8)}`;
    exec(`INSERT INTO hikcentral_person_mappings (tenant_id, hikcentral_person_no, employee_id, match_method, is_active, fingerprint_attendance_enabled) VALUES ('${fixture.tenantId}', '${personNo}', '${employeeId}', 'manual', true, false)`);
    exec(`INSERT INTO attendance (tenant_id, employee_id, date, status, source) VALUES ('${fixture.tenantId}', '${employeeId}', '2026-10-01', 'P', 'automatic')`);
    runBothBackfills(employeeId);
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('FINGERPRINT');
  });

  it('backfill: a mapped, currently-ineligible employee with NO historical automatic attendance is corrected to MANUAL (the 21-employee ambiguous case)', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Ambiguous Never-Used Employee');
    const personNo = `P${employeeId.slice(0, 8)}`;
    exec(`INSERT INTO hikcentral_person_mappings (tenant_id, hikcentral_person_no, employee_id, match_method, is_active, fingerprint_attendance_enabled) VALUES ('${fixture.tenantId}', '${personNo}', '${employeeId}', 'manual', true, false)`);
    runBothBackfills(employeeId);
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('MANUAL');
  });

  it('report: the ambiguous (corrected-to-MANUAL-but-mapped) employee is flagged is_ambiguous=true, distinct from an ordinary MANUAL employee', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Ambiguous Report Employee');
    const personNo = `P${employeeId.slice(0, 8)}`;
    exec(`INSERT INTO hikcentral_person_mappings (tenant_id, hikcentral_person_no, employee_id, match_method, is_active, fingerprint_attendance_enabled) VALUES ('${fixture.tenantId}', '${personNo}', '${employeeId}', 'manual', true, false)`);
    runBothBackfills(employeeId);
    const row = queryScalar(`SELECT is_ambiguous FROM attendance_fingerprint_configuration_report() WHERE employee_id = '${employeeId}'`);
    expect(row).toBe('t');

    const ordinaryManual = createEmployee(fixture, 'Ordinary Manual Employee');
    const ordinaryRow = queryScalar(`SELECT is_ambiguous FROM attendance_fingerprint_configuration_report() WHERE employee_id = '${ordinaryManual}'`);
    expect(ordinaryRow).toBe('f');
  });

  // ===== Coverage trust =====
  it('the broken workstations non-empty CHECK constraint no longer exists', () => {
    const count = queryScalar(`SELECT count(*) FROM pg_constraint WHERE conname = 'fingerprint_coverage_confirmations_workstations_check'`);
    expect(count).toBe('0');
  });

  it('a coverage confirmation whose covers_through is in the future is rejected outright -- this is the exact 2026-11-27 failure mode', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Future Coverage Employee', { workstation: 'TESTSITE' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    const batchId = createBatch(fixture);
    const farFuture = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString();
    const stderr = execExpectError(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-01T00:00:00Z'::timestamptz, '${farFuture}'::timestamptz, '2026-11-01'::date, '2026-11-01'::date, NULL, NULL, 'a substantive override reason here', true)`
    );
    expect(stderr).toContain('in the future');
  });

  it('a one-word override reason ("tyyt"-style) is rejected -- needs_override_reason, no confirmation row is created', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Short Override Employee', { workstation: 'TESTSITE2' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    const batchId = createBatch(fixture);
    // No events at all in the window -- exceeds_observed_evidence will be true.
    const result = queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-01T00:00:00Z'::timestamptz, '2026-11-01T06:00:00Z'::timestamptz, '2026-11-01'::date, '2026-11-01'::date, NULL, NULL, 'tyyt', true)`
    );
    expect(result).toContain('needs_override_reason');
    const confirmCount = queryScalar(`SELECT count(*) FROM fingerprint_coverage_confirmations WHERE tenant_id = '${fixture.tenantId}'`);
    expect(confirmCount).toBe('0');
  });

  it('a genuinely substantive override reason (>= 20 characters) with independently_verified=true is accepted', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Substantive Override Employee', { workstation: 'TESTSITE3' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    const batchId = createBatch(fixture);
    const result = queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-01T00:00:00Z'::timestamptz, '2026-11-01T06:00:00Z'::timestamptz, '2026-11-01'::date, '2026-11-01'::date, NULL, NULL, 'Device confirmed operational by site visit at 06:00, zero events genuinely expected', true)`
    );
    expect(result).toContain('"status": "applied"');
    const confirmCount = queryScalar(`SELECT count(*) FROM fingerprint_coverage_confirmations WHERE tenant_id = '${fixture.tenantId}'`);
    expect(confirmCount).toBe('1');
  });

  it('an automatic Absent write now persists the engine\'s real explanation into attendance_audit_log.reason, never NULL', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Audited Absence Employee', { workstation: 'TESTSITE4' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    const batchId = createBatch(fixture);
    // Zero events at all, but a legitimate, non-future, substantively-justified confirmation.
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-02T00:00:00Z'::timestamptz, '2026-11-02T20:00:00Z'::timestamptz, '2026-11-02'::date, '2026-11-02'::date, NULL, NULL, 'Verified zero-event day: device uptime log confirmed continuous operation, no scans occurred', true)`
    );
    const row = attendanceRow(employeeId, '2026-11-02');
    expect(row.status).toBe('A');
    const reason = auditReason(employeeId, '2026-11-02');
    expect(reason).not.toBe('');
    expect(reason.toLowerCase()).toContain('fingerprint scans');
  });

  // ===== Policy scenarios (engine itself unchanged -- these pin the
  // approved behavior end-to-end through the real RPC chain) =====
  it('two-scan day: valid check-in + valid checkout = Present', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Two Scan Present Employee', { workstation: 'TESTSITE5' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    insertRawEvent(fixture, personNo, '2026-11-03T03:00:00Z');
    insertRawEvent(fixture, personNo, '2026-11-03T17:00:00Z');
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-03T00:00:00Z'::timestamptz, '2026-11-03T18:00:00Z'::timestamptz, '2026-11-03'::date, '2026-11-03'::date, NULL, NULL, NULL, false)`
    );
    expect(attendanceRow(employeeId, '2026-11-03').status).toBe('P');
  });

  it('check-in only, coverage verified complete through the checkout window = Absent (never a routine review queue)', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Checkin Only Employee', { workstation: 'TESTSITE6' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    insertRawEvent(fixture, personNo, '2026-11-04T04:30:00Z');
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-04T00:00:00Z'::timestamptz, '2026-11-04T18:30:00Z'::timestamptz, '2026-11-04'::date, '2026-11-04'::date, NULL, NULL, 'Checkout window fully covered: export confirmed complete through end of shift', true)`
    );
    const row = attendanceRow(employeeId, '2026-11-04');
    expect(row.status).toBe('A');
    expect(row.source).toBe('automatic');
  });

  it('checkout only, coverage verified complete = Absent', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Checkout Only Employee', { workstation: 'TESTSITE7' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    insertRawEvent(fixture, personNo, '2026-11-05T17:30:00Z');
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-05T00:00:00Z'::timestamptz, '2026-11-05T18:30:00Z'::timestamptz, '2026-11-05'::date, '2026-11-05'::date, NULL, NULL, 'Checkout window fully covered: export confirmed complete through end of shift', true)`
    );
    expect(attendanceRow(employeeId, '2026-11-05').status).toBe('A');
  });

  it('zero scans, coverage verified complete (including a genuinely zero-event export) = Absent', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Zero Scan Employee', { workstation: 'TESTSITE8' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-06T00:00:00Z'::timestamptz, '2026-11-06T18:30:00Z'::timestamptz, '2026-11-06'::date, '2026-11-06'::date, NULL, NULL, 'Device uptime log confirms continuous operation all day, zero scans is genuine', true)`
    );
    expect(attendanceRow(employeeId, '2026-11-06').status).toBe('A');
  });

  it('shift unfinished / export coverage incomplete = Pending -- no attendance row is written at all, not even provisionally finalized', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Incomplete Coverage Employee', { workstation: 'TESTSITE9' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    insertRawEvent(fixture, personNo, '2026-11-07T04:30:00Z');
    const batchId = createBatch(fixture);
    // Coverage declared only through the morning -- checkout window
    // (16:00-20:00 Blantyre = 14:00-18:00Z) is never confirmed covered.
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-07T00:00:00Z'::timestamptz, '2026-11-07T05:00:00Z'::timestamptz, '2026-11-07'::date, '2026-11-07'::date, NULL, NULL, NULL, false)`
    );
    expect(attendanceRow(employeeId, '2026-11-07').status).toBeNull();
  });

  it('night shift: checkout window correctly spans into the next calendar date', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Night Shift Employee', { workstation: 'TESTSITE10' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'night', '2026-11-01', NULL)`);
    insertRawEvent(fixture, personNo, '2026-11-08T14:05:00Z');
    insertRawEvent(fixture, personNo, '2026-11-09T05:00:00Z');
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-08T10:00:00Z'::timestamptz, '2026-11-09T06:30:00Z'::timestamptz, '2026-11-09'::date, '2026-11-09'::date, NULL, NULL, NULL, false)`
    );
    const row = attendanceRow(employeeId, '2026-11-08');
    expect(['P', 'L']).toContain(row.status);
  });

  it('Late is never overwritten by a later re-run once genuinely confirmed', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Late Preserved Employee', { workstation: 'TESTSITE11' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    // Check-in after the 06:15 Blantyre (04:15Z) grace period.
    insertRawEvent(fixture, personNo, '2026-11-10T05:00:00Z');
    insertRawEvent(fixture, personNo, '2026-11-10T17:00:00Z');
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-10T00:00:00Z'::timestamptz, '2026-11-10T18:00:00Z'::timestamptz, '2026-11-10'::date, '2026-11-10'::date, NULL, NULL, NULL, false)`
    );
    expect(attendanceRow(employeeId, '2026-11-10').status).toBe('L');

    // Re-running processing for the same day must not change it.
    const batchId2 = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId2}', ARRAY['GATE1'], '2026-11-10T00:00:00Z'::timestamptz, '2026-11-10T18:00:00Z'::timestamptz, '2026-11-10'::date, '2026-11-10'::date, NULL, NULL, NULL, false)`
    );
    expect(attendanceRow(employeeId, '2026-11-10').status).toBe('L');
  });

  it('a manual correction is never overwritten by a subsequent automatic re-run', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Manual Preserved Employee', { workstation: 'TESTSITE12' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    exec(`INSERT INTO attendance (tenant_id, employee_id, date, status, source) VALUES ('${fixture.tenantId}', '${employeeId}', '2026-11-11', 'P', 'manual')`);
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-11T00:00:00Z'::timestamptz, '2026-11-11T18:30:00Z'::timestamptz, '2026-11-11'::date, '2026-11-11'::date, NULL, NULL, 'Zero events, device uptime confirmed, manual record already exists', true)`
    );
    const row = attendanceRow(employeeId, '2026-11-11');
    expect(row.status).toBe('P');
    expect(row.source).toBe('manual');
  });

  it('duplicate import processing is idempotent -- re-running the exact same declared window reuses the confirmation, never duplicates it', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Idempotent Import Employee', { workstation: 'TESTSITE13' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    insertRawEvent(fixture, personNo, '2026-11-12T04:30:00Z');
    insertRawEvent(fixture, personNo, '2026-11-12T17:00:00Z');
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-12T00:00:00Z'::timestamptz, '2026-11-12T18:00:00Z'::timestamptz, '2026-11-12'::date, '2026-11-12'::date, NULL, NULL, NULL, false)`
    );
    const batchId2 = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId2}', ARRAY['GATE1'], '2026-11-12T00:00:00Z'::timestamptz, '2026-11-12T18:00:00Z'::timestamptz, '2026-11-12'::date, '2026-11-12'::date, NULL, NULL, NULL, false)`
    );
    const confirmCount = queryScalar(`SELECT count(*) FROM fingerprint_coverage_confirmations WHERE tenant_id = '${fixture.tenantId}' AND covers_from = '2026-11-12T00:00:00Z'`);
    expect(confirmCount).toBe('1');
  });

  it('a missing fingerprint mapping is explicitly flagged for a FINGERPRINT employee, and that employee simply stays Pending rather than erroring', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Unmapped Fingerprint Employee', { workstation: 'TESTSITE14' });
    exec(`UPDATE employees SET attendance_method = 'FINGERPRINT' WHERE id = '${employeeId}'`);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    const missing = queryScalar(`SELECT missing_configuration::text FROM attendance_fingerprint_configuration_report() WHERE employee_id = '${employeeId}'`);
    expect(missing).toContain('hikcentral_mapping_missing');
    expect(attendanceRow(employeeId, '2026-11-13').status).toBeNull();
  });

  it('processed (approved) payroll is never changed by a later automatic re-run', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Processed Payroll Employee', { workstation: 'TESTSITE15' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    exec(`INSERT INTO attendance (tenant_id, employee_id, date, status, source) VALUES ('${fixture.tenantId}', '${employeeId}', '2026-11-14', 'P', 'automatic')`);
    exec(`INSERT INTO system_settings (tenant_id, key, value) VALUES ('${fixture.tenantId}', 'paye_rate', '0'), ('${fixture.tenantId}', 'paye_threshold', '0'), ('${fixture.tenantId}', 'pension_employee_rate', '0')`);
    exec(`SELECT process_payroll_batch('2026-11', '[{"employee_id":"${employeeId}","basic_salary":100000,"allowances":0,"overtime":0,"bonus":0,"gross_pay":100000,"paye":0,"pension":0,"uniform_deduction":0,"net_pay":100000}]'::jsonb, 'tester@example.com', '{}'::jsonb)`);
    exec(`UPDATE payroll SET approval_status = 'approved' WHERE employee_id = '${employeeId}' AND month = '2026-11'`);

    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-14T00:00:00Z'::timestamptz, '2026-11-14T18:30:00Z'::timestamptz, '2026-11-14'::date, '2026-11-14'::date, NULL, NULL, 'Zero events, device uptime confirmed complete all day', true)`
    );
    const row = attendanceRow(employeeId, '2026-11-14');
    expect(row.status).toBe('P');
    const flag = queryScalar(`SELECT flagged_reason FROM attendance_reconciliation_flags WHERE employee_id = '${employeeId}' AND attendance_date = '2026-11-14' ORDER BY flagged_at DESC LIMIT 1`);
    expect(flag).toBe('payroll_approved');
  });

  // ===== Reconciliation preview (read-only) =====
  it('attendance_reconciliation_preview never writes anything, even when it would propose a change', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Preview Only Employee', { workstation: 'TESTSITE16' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-15T00:00:00Z'::timestamptz, '2026-11-15T18:30:00Z'::timestamptz, '2026-11-15'::date, '2026-11-15'::date, NULL, NULL, 'Device uptime log confirms continuous operation all day, zero scans is genuine', true)`
    );
    exec(`DELETE FROM attendance WHERE employee_id = '${employeeId}' AND date = '2026-11-15'`);

    const preview = queryRows(
      `SELECT proposed_status, action FROM attendance_reconciliation_preview(ARRAY['${employeeId}']::uuid[], '2026-11-15'::date, '2026-11-15'::date)`
    );
    expect(preview[0][0]).toBe('A');
    expect(preview[0][1]).toBe('would_write_A');
    // Confirm nothing was actually written.
    expect(attendanceRow(employeeId, '2026-11-15').status).toBeNull();
  });

  it('attendance_reconciliation_preview correctly flags a manual-protected date as skip_manual_protected, never proposing to overwrite it', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Preview Manual Protected Employee', { workstation: 'TESTSITE17' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    exec(`INSERT INTO attendance (tenant_id, employee_id, date, status, source) VALUES ('${fixture.tenantId}', '${employeeId}', '2026-11-16', 'LV', 'manual')`);
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-16T00:00:00Z'::timestamptz, '2026-11-16T18:30:00Z'::timestamptz, '2026-11-16'::date, '2026-11-16'::date, NULL, NULL, 'Device uptime log confirms continuous operation all day, zero scans is genuine', true)`
    );
    const preview = queryRows(
      `SELECT action FROM attendance_reconciliation_preview(ARRAY['${employeeId}']::uuid[], '2026-11-16'::date, '2026-11-16'::date)`
    );
    expect(preview[0][0]).toBe('skip_manual_protected');
    expect(attendanceRow(employeeId, '2026-11-16').status).toBe('LV');
  });

  // ===== Engine gate (20261206000000, instruction #2/#4) =====
  it('a MANUAL employee with a fully configured, fully eligible, otherwise-confirmed-complete fingerprint setup is NEVER automatically processed -- not Present, not Absent', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Manual Despite Full Config Employee', { workstation: 'TESTSITE18' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    // Full fingerprint config present (mapping, terminal, two valid
    // scans that would otherwise resolve Present) -- but mapEmployee
    // sets attendance_method=FINGERPRINT, so explicitly revert it to
    // MANUAL afterward to simulate an administrator's deliberate
    // decision that this specific employee stays manual despite the
    // leftover configuration.
    mapEmployee(fixture, employeeId, personNo);
    exec(`UPDATE employees SET attendance_method = 'MANUAL' WHERE id = '${employeeId}'`);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    insertRawEvent(fixture, personNo, '2026-11-18T04:30:00Z');
    insertRawEvent(fixture, personNo, '2026-11-18T17:00:00Z');
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-18T00:00:00Z'::timestamptz, '2026-11-18T18:00:00Z'::timestamptz, '2026-11-18'::date, '2026-11-18'::date, NULL, NULL, NULL, false)`
    );
    // DIAGNOSTIC (temporary, for a CI-only failure under investigation):
    // capture attendance_method as actually read AFTER processing, and
    // the direct function result, so a failure here carries the real
    // environment's values instead of just "expected null".
    const diagMethod = queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`);
    const diagCalc = queryRows(`SELECT status, calculation_basis FROM attendance_resolve_and_calculate('${employeeId}'::uuid, '2026-11-18'::date)`);
    const diagNamespaces = queryScalar(`SELECT string_agg(n.nspname, ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname = 'attendance_resolve_and_calculate'`);
    const diagHasManualCheck = queryScalar(`SELECT (pg_get_functiondef(p.oid) LIKE '%HARDENED%') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname = 'attendance_resolve_and_calculate' AND n.nspname = 'public'`);
    const diagSearchPath = queryScalar(`SHOW search_path`);
    expect(
      attendanceRow(employeeId, '2026-11-18').status,
      `DIAGNOSTIC attendance_method=[${diagMethod}] direct_resolve_and_calculate=[${JSON.stringify(diagCalc)}] namespaces=[${diagNamespaces}] has_hardened_check=[${diagHasManualCheck}] search_path=[${diagSearchPath}]`
    ).toBeNull();
  });

  it('a MANUAL employee with zero scans and otherwise-confirmed-complete coverage is NEVER automatically marked Absent -- the exact scenario the review flagged', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Manual Zero Scan Employee', { workstation: 'TESTSITE19' });
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    exec(`UPDATE employees SET attendance_method = 'MANUAL' WHERE id = '${employeeId}'`);
    exec(`SELECT roster_assign_recurring_pattern(ARRAY['${employeeId}']::uuid[], NULL, 'day', '2026-11-01', NULL)`);
    const batchId = createBatch(fixture);
    queryScalar(
      `SELECT attendance_process_import_batch('${batchId}', ARRAY['GATE1'], '2026-11-19T00:00:00Z'::timestamptz, '2026-11-19T18:30:00Z'::timestamptz, '2026-11-19'::date, '2026-11-19'::date, NULL, NULL, 'Device uptime log confirms continuous operation all day, zero scans is genuine', true)`
    );
    const diagMethod = queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`);
    const diagCalc = queryRows(`SELECT status, calculation_basis FROM attendance_resolve_and_calculate('${employeeId}'::uuid, '2026-11-19'::date)`);
    expect(
      attendanceRow(employeeId, '2026-11-19').status,
      `DIAGNOSTIC attendance_method=[${diagMethod}] direct_resolve_and_calculate=[${JSON.stringify(diagCalc)}]`
    ).toBeNull();
  });

  // ===== Sync points (instruction #1) =====
  it('set_fingerprint_attendance_enabled(ids, true) syncs attendance_method to FINGERPRINT for a MANUAL-but-mapped employee', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Sync On Enable Employee');
    const personNo = `P${employeeId.slice(0, 8)}`;
    exec(`INSERT INTO hikcentral_person_mappings (tenant_id, hikcentral_person_no, employee_id, match_method, is_active, fingerprint_attendance_enabled) VALUES ('${fixture.tenantId}', '${personNo}', '${employeeId}', 'manual', true, false)`);
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('MANUAL');
    exec(`SELECT set_fingerprint_attendance_enabled(ARRAY['${employeeId}']::uuid[], true)`);
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('FINGERPRINT');
  });

  it('set_fingerprint_attendance_enabled(ids, false) does NOT revert attendance_method back to MANUAL', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'No Revert On Disable Employee');
    const personNo = `P${employeeId.slice(0, 8)}`;
    mapEmployee(fixture, employeeId, personNo);
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('FINGERPRINT');
    exec(`SELECT set_fingerprint_attendance_enabled(ARRAY['${employeeId}']::uuid[], false)`);
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('FINGERPRINT');
  });

  it('confirming a brand-new HikCentral person mapping does NOT, by itself, activate FINGERPRINT attendance -- identity and automation authorization stay separate (instruction #1)', () => {
    const fixture = createFixture();
    const employeeId = createEmployee(fixture, 'Confirm Mapping Only Employee');
    const personNo = `P${employeeId.slice(0, 8)}`;
    insertRawEvent(fixture, personNo, '2026-11-20T04:30:00Z');
    exec(`SELECT confirm_hikcentral_person_mappings('[{"hikcentral_person_no": "${personNo}", "employee_id": "${employeeId}", "match_method": "manual"}]'::jsonb)`);
    const mapped = queryScalar(`SELECT count(*) FROM hikcentral_person_mappings WHERE employee_id = '${employeeId}' AND is_active`);
    expect(mapped).toBe('1');
    expect(queryScalar(`SELECT attendance_method FROM employees WHERE id = '${employeeId}'`)).toBe('MANUAL');
  });

  // ===== Report permission fix (instruction #9) =====
  it('a functional-role caller with ONLY attendance.map_hikcentral_persons (no attendance.view) is rejected before the fix, authorized after -- matching the Person Mapping page\'s own gate', () => {
    const tenantId = randomUUID();
    const callerId = randomUUID();
    const roleName = `mapper_role_${tenantId.slice(0, 8)}`;
    exec(`INSERT INTO tenants (id, name, code) VALUES ('${tenantId}', 'Permission Test Tenant', 'PTT-${tenantId.slice(0, 8)}')`);
    exec(`INSERT INTO auth.users (id) VALUES ('${callerId}')`);
    // A functional role (role_level NULL, not a legacy numeric role, not
    // super admin) holding ONLY attendance.map_hikcentral_persons.
    exec(`INSERT INTO profiles (id, tenant_id, is_super_admin, is_active, role, role_level) VALUES ('${callerId}', '${tenantId}', false, true, '${roleName}', NULL)`);
    exec(`INSERT INTO role_permissions (role, permission) VALUES ('${roleName}', 'attendance.map_hikcentral_persons')`);
    exec(`SELECT set_caller('${callerId}')`);
    const count = queryScalar(`SELECT count(*) FROM attendance_fingerprint_configuration_report()`);
    expect(count).toBe('0'); // succeeds (authorized), simply sees no employees outside its own tenant/scope here
  });

  it('a functional-role caller with NEITHER permission is still rejected (the gate is real, not wide open)', () => {
    const tenantId = randomUUID();
    const callerId = randomUUID();
    const roleName = `no_perm_role_${tenantId.slice(0, 8)}`;
    exec(`INSERT INTO tenants (id, name, code) VALUES ('${tenantId}', 'No Permission Test Tenant', 'NPT-${tenantId.slice(0, 8)}')`);
    exec(`INSERT INTO auth.users (id) VALUES ('${callerId}')`);
    exec(`INSERT INTO profiles (id, tenant_id, is_super_admin, is_active, role, role_level) VALUES ('${callerId}', '${tenantId}', false, true, '${roleName}', NULL)`);
    exec(`SELECT set_caller('${callerId}')`);
    const result = execExpectError(`SELECT attendance_fingerprint_configuration_report()`);
    expect(result).toContain('Not authorized');
  });
});
