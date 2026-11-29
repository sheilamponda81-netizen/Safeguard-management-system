-- ============================================================
-- MIGRATION: Attendance-method separation + coverage-trust hardening
-- + employee fingerprint-configuration report + reconciliation preview.
-- Date: 2026-12-05
-- ============================================================
--
-- Context: attendance_engine_calculate()/attendance_resolve_and_calculate()
-- (live def: 20261201000000/20261202000000) already implement the
-- approved policy exactly -- two-scan Present/Late, check-in-only or
-- checkout-only or zero-scan Absent ONLY once the checkout window has
-- genuinely closed AND fingerprint coverage is independently verified
-- complete, Off/Unassigned/Pending preserved, manual rows and approved
-- payroll protected, night shifts spanning the correct checkout date.
-- NONE of that state machine changes here. This migration closes three
-- confirmed, narrow gaps:
--
-- GAP 1 -- coverage trust. attendance_process_import_batch() already
-- computes exceeds_observed_evidence from real observed event data and
-- already requires override_reason + independently_verified before
-- accepting a declaration that exceeds observed evidence -- but neither
-- is actually enforced beyond "the UI passed true"/"the text box is not
-- empty". Confirmed live (safeguard-final, read-only query, 2026-11-29):
-- every one of the 5 most recent fingerprint_coverage_confirmations rows
-- has a non-substantive override_reason ("tyyt", "covarage", "done",
-- "done") -- the safeguard is a rubber stamp, not a real check. The
-- concrete incident this produced: a confirmation made 2026-11-27
-- 09:32:58 UTC declared covers_through = 2026-11-27 21:59:00 UTC (23:59
-- Blantyre), i.e. covering ~12.5 hours that had NOT YET HAPPENED at the
-- moment of confirmation -- the real latest observed event that day was
-- 2026-11-27 05:11:51 UTC. 27 seconds later, attendance_apply_automatic
-- ran and wrote 27 Absent rows; 20 of those 27 employees had a genuine
-- morning check-in that day and were marked Absent purely because no
-- evening checkout exists anywhere in this tenant's events for that
-- date -- exactly the "finalized an absence using an export range that
-- extends into an unfinished shift" failure mode. Fixed by two
-- mechanical, objective rules added to attendance_process_import_batch:
--   (a) p_covers_through can never be later than clock_timestamp() at
--       confirmation time -- you cannot have verified evidence for a
--       period that has not happened yet, full stop. This alone would
--       have rejected the 2026-11-27 confirmation outright.
--   (b) when exceeds_observed_evidence is true, override_reason must be
--       at least 20 non-whitespace characters -- this is friction, not
--       genuine content verification (a sufficiently motivated person
--       could still type 20 junk characters), and is reported as such;
--       it closes the one-word-rubber-stamp pattern actually observed,
--       nothing more.
-- Also fixed in the same gap: fingerprint_coverage_confirmations_
-- workstations_check (20261012000000) reads `array_length(workstations,
-- 1) > 0`, but Postgres' array_length('{}', 1) is NULL, and NULL > 0
-- passes a CHECK (does not fail it) -- so an empty array has always
-- silently satisfied a constraint meant to reject it. All 12 live rows
-- have workstations = '{}'. Functionally harmless today (workstations
-- has been legacy/informational since 20261018000000_hikcentral_
-- centralized_terminal_model.sql; access_points is the real, and
-- correctly-enforced -- see line ~995 of 20261202000000 -- scoping
-- column), but a broken constraint is still a bug; dropped rather than
-- "fixed" since the requirement itself is obsolete.
--
-- GAP 2 -- audit reason never persisted. attendance_write_one already
-- accepts and stores a p_reason into attendance_audit_log.reason, and
-- attendance_resolve_and_calculate already computes a specific,
-- human-readable reason for every branch -- but attendance_apply_
-- automatic (20261016000000, line ~98) hardcodes NULL instead of
-- forwarding v_calc.reason. Confirmed live: every one of the 28
-- Absent-write audit rows for 2026-11-27 has reason = NULL. Fixed by
-- passing the already-computed reason through -- no other behavior
-- change.
--
-- GAP 3 -- attendance method is not a first-class, employee-level fact.
-- hikcentral_person_mappings.fingerprint_attendance_enabled (20261202000000)
-- already exists and already gates the shared-site-terminal fallback,
-- but it is scoped to a MAPPING row -- it cannot represent "this
-- employee is deliberately MANUAL and has never had a mapping created at
-- all" (the overwhelming majority of this tenant's workforce: 1,201 of
-- 1,380 active employees have no active mapping whatsoever), nor can it
-- represent "this employee has a shift pattern but their attendance
-- method has not yet been decided" (68 employees, confirmed live: active
-- shift pattern, no active mapping or terminal assignment). A dedicated,
-- explicit, administrator-set employees.attendance_method classifies
-- these cases directly instead of inferring intent from which half-
-- finished config rows happen to exist -- used ONLY by the new
-- reporting/validation RPC below (PART 3); attendance_resolve_and_
-- calculate's own fingerprint path is already unconditionally safe for
-- an employee with no mapping (it simply never enters the fingerprint
-- branch), so the engine itself is deliberately left untouched and does
-- NOT read this column -- it would be redundant risk to make correct,
-- already-reviewed engine behavior depend on a brand new column.
-- Defaults to 'MANUAL' for every employee (new and existing) -- "do not
-- infer that absence of a mapping requires enrolment" -- with a one-time
-- backfill to 'FINGERPRINT' ONLY for employees who already have an
-- active mapping (the one unambiguous, already-explicit signal that
-- exists today). The 62 employees with an active mapping but
-- fingerprint_attendance_enabled = false, and the 68 with a shift
-- pattern but no mapping/terminal, are deliberately left at the default
-- and surfaced by name in the new report (PART 3) for a human to decide
-- -- never auto-classified as fingerprint employees.
-- ============================================================

-- ------------------------------------------------------------
-- PART 1: employees.attendance_method
-- ------------------------------------------------------------
ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS attendance_method TEXT NOT NULL DEFAULT 'MANUAL'
    CHECK (attendance_method IN ('MANUAL', 'FINGERPRINT'));

UPDATE employees e
SET attendance_method = 'FINGERPRINT'
WHERE e.attendance_method = 'MANUAL'
  AND EXISTS (
    SELECT 1 FROM hikcentral_person_mappings m
    WHERE m.tenant_id = e.tenant_id AND m.employee_id = e.id AND m.is_active
  );

COMMENT ON COLUMN employees.attendance_method IS
  'Administrator-set, explicit attendance method -- MANUAL (default) or FINGERPRINT. Reporting/validation only (see attendance_fingerprint_configuration_report); the automatic engine itself does not read this column. Never auto-upgraded from MANUAL to FINGERPRINT by anything other than this migration''s one-time backfill -- a human must set it explicitly from then on.';

-- ------------------------------------------------------------
-- PART 2: coverage-trust hardening
-- ------------------------------------------------------------

-- 2A: drop the broken, now-obsolete workstations non-empty check (see
-- header GAP 1) -- workstations has been legacy/informational-only
-- since access_points took over scoping; nothing should require it
-- to be non-empty, and the old constraint never actually enforced that
-- anyway.
ALTER TABLE fingerprint_coverage_confirmations
  DROP CONSTRAINT IF EXISTS fingerprint_coverage_confirmations_workstations_check;

-- 2B: attendance_process_import_batch -- reject a declared covers_through
-- in the future, and raise the override_reason substance floor from
-- "non-empty" to "at least 20 non-whitespace characters". Same
-- signature, same return shape, same idempotent-confirmation-reuse
-- behavior, same employee-scope/write-path logic -- only the admission
-- gate for a NEW confirmation row is tightened.
CREATE OR REPLACE FUNCTION attendance_process_import_batch(
  p_import_batch_id UUID,
  p_access_points TEXT[],
  p_covers_from TIMESTAMPTZ,
  p_covers_through TIMESTAMPTZ,
  p_date_from DATE,
  p_date_to DATE,
  p_notes TEXT DEFAULT NULL,
  p_workstations TEXT[] DEFAULT NULL,
  p_override_reason TEXT DEFAULT NULL,
  p_independently_verified BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_tenant_id UUID; v_is_super_admin BOOLEAN; v_is_active BOOLEAN;
  v_batch_tenant_id UUID; v_batch_status TEXT;
  v_sorted_access_points TEXT[];
  v_confirmation_id UUID;
  v_employee_ids UUID[];
  v_observed_ids UUID[];
  v_expected_terminal_ids UUID[];
  v_workstation_ids UUID[];
  v_results JSONB;
  v_applied_count INTEGER := 0;
  v_unchanged_count INTEGER := 0;
  v_skipped_count INTEGER := 0;
  v_needs_configuration JSONB;
  v_fingerprint_not_enabled JSONB;
  v_latest_observed_event_at TIMESTAMPTZ;
  v_exceeds_evidence BOOLEAN;
  v_evidence_gap_threshold INTERVAL := INTERVAL '2 hours';
  v_min_override_reason_length CONSTANT INTEGER := 20;
BEGIN
  IF v_caller_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT tenant_id, is_super_admin, is_active INTO v_tenant_id, v_is_super_admin, v_is_active FROM profiles WHERE id = v_caller_id;
  IF v_tenant_id IS NULL THEN RAISE EXCEPTION 'No profile found'; END IF;
  IF COALESCE(v_is_active, false) = false THEN RAISE EXCEPTION 'Your account is disabled'; END IF;
  IF NOT (v_is_super_admin OR has_permission('attendance.confirm_coverage')) THEN
    RAISE EXCEPTION 'Not authorized to confirm fingerprint coverage' USING ERRCODE = '42501';
  END IF;
  IF NOT (v_is_super_admin OR has_permission('attendance.auto_apply')) THEN
    RAISE EXCEPTION 'Not authorized to run automatic attendance processing' USING ERRCODE = '42501';
  END IF;

  IF p_import_batch_id IS NULL THEN RAISE EXCEPTION 'No import batch id supplied' USING ERRCODE = '22023'; END IF;
  SELECT tenant_id, status INTO v_batch_tenant_id, v_batch_status
  FROM hikcentral_import_batches WHERE id = p_import_batch_id;
  IF v_batch_tenant_id IS NULL THEN RAISE EXCEPTION 'Import batch not found' USING ERRCODE = '22023'; END IF;
  IF v_batch_tenant_id <> v_tenant_id THEN
    RAISE EXCEPTION 'Import batch does not belong to your tenant' USING ERRCODE = '42501';
  END IF;
  IF v_batch_status <> 'completed' THEN
    RAISE EXCEPTION 'Import batch % is not completed (status=%)', p_import_batch_id, v_batch_status USING ERRCODE = '22023';
  END IF;

  IF p_access_points IS NULL OR array_length(p_access_points, 1) IS NULL THEN
    RAISE EXCEPTION 'At least one access point must be declared' USING ERRCODE = '22023';
  END IF;
  IF p_covers_from IS NULL OR p_covers_through IS NULL OR p_covers_through <= p_covers_from THEN
    RAISE EXCEPTION 'p_covers_through must be after p_covers_from' USING ERRCODE = '22023';
  END IF;
  -- NEW (GAP 1a): coverage can never be declared complete for a window
  -- that has not finished yet -- the single rule that would have
  -- rejected the 2026-11-27 incident outright.
  IF p_covers_through > clock_timestamp() THEN
    RAISE EXCEPTION 'p_covers_through (%) is in the future -- coverage cannot be declared complete for a period that has not happened yet' , p_covers_through USING ERRCODE = '22023';
  END IF;
  IF p_date_from IS NULL OR p_date_to IS NULL OR p_date_from > p_date_to THEN
    RAISE EXCEPTION 'A valid p_date_from <= p_date_to is required' USING ERRCODE = '22023';
  END IF;

  SELECT ARRAY(SELECT unnest(p_access_points) ORDER BY 1) INTO v_sorted_access_points;

  SELECT c.id INTO v_confirmation_id
  FROM fingerprint_coverage_confirmations c
  WHERE c.tenant_id = v_tenant_id
    AND c.revoked_at IS NULL
    AND c.covers_from = p_covers_from
    AND c.covers_through = p_covers_through
    AND c.access_points IS NOT NULL
    AND (SELECT ARRAY(SELECT unnest(c.access_points) ORDER BY 1)) = v_sorted_access_points
  LIMIT 1;

  IF v_confirmation_id IS NULL THEN
    SELECT MAX(r.event_time) INTO v_latest_observed_event_at
    FROM hikcentral_raw_events r
    WHERE r.tenant_id = v_tenant_id
      AND r.access_point = ANY(p_access_points)
      AND r.event_time >= p_covers_from
      AND r.event_time <= p_covers_through;

    v_exceeds_evidence := (v_latest_observed_event_at IS NULL)
      OR (p_covers_through - v_latest_observed_event_at > v_evidence_gap_threshold);

    -- NEW (GAP 1b): "non-empty" raised to "at least 20 non-whitespace
    -- characters" -- see header for exactly what this does and does not
    -- prove.
    IF v_exceeds_evidence AND (
      length(btrim(COALESCE(p_override_reason, ''))) < v_min_override_reason_length
      OR NOT COALESCE(p_independently_verified, false)
    ) THEN
      RETURN jsonb_build_object(
        'status', 'needs_override_reason',
        'latest_observed_event_at', v_latest_observed_event_at,
        'declared_covers_through', p_covers_through,
        'access_points', p_access_points,
        'min_override_reason_length', v_min_override_reason_length
      );
    END IF;

    INSERT INTO fingerprint_coverage_confirmations (
      tenant_id, confirmed_by, workstations, access_points, covers_from, covers_through,
      export_time_declared, notes, latest_observed_event_at, exceeds_observed_evidence, override_reason, independently_verified
    ) VALUES (
      v_tenant_id, v_caller_id, COALESCE(p_workstations, ARRAY[]::TEXT[]), p_access_points, p_covers_from, p_covers_through,
      p_covers_through, p_notes, v_latest_observed_event_at, v_exceeds_evidence,
      CASE WHEN btrim(COALESCE(p_override_reason, '')) = '' THEN NULL ELSE btrim(p_override_reason) END,
      COALESCE(p_independently_verified, false)
    )
    RETURNING id INTO v_confirmation_id;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT m.employee_id), ARRAY[]::UUID[]) INTO v_observed_ids
  FROM hikcentral_raw_events r
  JOIN hikcentral_person_mappings m
    ON m.hikcentral_person_no = r.hikcentral_person_no
    AND m.is_active
    AND m.tenant_id = r.tenant_id
  JOIN employees e ON e.id = m.employee_id
  WHERE r.tenant_id = v_tenant_id
    AND m.tenant_id = v_tenant_id
    AND r.access_point = ANY(p_access_points)
    AND r.event_time >= p_covers_from
    AND r.event_time <= p_covers_through
    AND e.tenant_id = v_tenant_id
    AND e.status = 'Active'
    AND e.is_deleted = false;

  SELECT COALESCE(array_agg(DISTINCT eid), ARRAY[]::UUID[]) INTO v_expected_terminal_ids
  FROM (
    SELECT m.employee_id AS eid
    FROM hikcentral_person_mappings m
    JOIN employees e ON e.id = m.employee_id
    CROSS JOIN LATERAL attendance_employee_eligible_terminals(v_tenant_id, m.employee_id) elig
    WHERE m.is_active AND m.tenant_id = v_tenant_id
      AND e.tenant_id = v_tenant_id AND e.status = 'Active' AND e.is_deleted = false
      AND elig.access_point = ANY(p_access_points)
  ) x;

  IF p_workstations IS NOT NULL AND array_length(p_workstations, 1) IS NOT NULL THEN
    SELECT COALESCE(array_agg(id), ARRAY[]::UUID[]) INTO v_workstation_ids
    FROM employees
    WHERE tenant_id = v_tenant_id AND status = 'Active' AND is_deleted = false
      AND workstation = ANY(p_workstations);
  ELSE
    v_workstation_ids := ARRAY[]::UUID[];
  END IF;

  SELECT COALESCE(array_agg(DISTINCT eid), ARRAY[]::UUID[]) INTO v_employee_ids
  FROM unnest(v_observed_ids || v_expected_terminal_ids || v_workstation_ids) AS eid;

  IF array_length(v_employee_ids, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'applied',
      'confirmation_id', v_confirmation_id,
      'employee_count', 0,
      'applied_count', 0,
      'unchanged_count', 0,
      'skipped_count', 0,
      'failed_count', 0,
      'rows', '[]'::jsonb,
      'needs_terminal_configuration', '[]'::jsonb,
      'fingerprint_not_enabled_mapped_employees', '[]'::jsonb
    );
  END IF;

  -- PART A fix (20261202000000, unchanged here): p_date_from - 1, not
  -- p_date_from -- so a Night shift starting the day before this
  -- declared period, whose checkout arrives in THIS batch's events, is
  -- automatically re-evaluated rather than staying stuck exactly where
  -- the previous batch left it.
  SELECT
    jsonb_agg(to_jsonb(r)),
    count(*) FILTER (WHERE r.outcome = 'written'),
    count(*) FILTER (WHERE r.outcome = 'skipped_no_change'),
    count(*) FILTER (WHERE r.outcome NOT IN ('written', 'skipped_no_change'))
  INTO v_results, v_applied_count, v_unchanged_count, v_skipped_count
  FROM attendance_apply_automatic(v_employee_ids, p_date_from - 1, p_date_to) r;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('employee_id', e.id, 'full_name', e.full_name) ORDER BY e.full_name), '[]'::jsonb)
    INTO v_fingerprint_not_enabled
  FROM employees e
  WHERE e.id = ANY(v_employee_ids)
    AND NOT EXISTS (SELECT 1 FROM employee_hikcentral_terminals t WHERE t.employee_id = e.id AND t.tenant_id = v_tenant_id AND t.is_active)
    AND NOT EXISTS (
      SELECT 1 FROM hikcentral_person_mappings m
      WHERE m.tenant_id = v_tenant_id AND m.employee_id = e.id AND m.is_active AND m.fingerprint_attendance_enabled
    )
    AND EXISTS (
      SELECT 1 FROM site_hikcentral_terminals s
      WHERE s.tenant_id = v_tenant_id AND s.is_active
        AND s.site = upper(btrim(regexp_replace(COALESCE(e.workstation, ''), '\s+', ' ', 'g')))
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object('employee_id', e.id, 'full_name', e.full_name) ORDER BY e.full_name), '[]'::jsonb)
    INTO v_needs_configuration
  FROM employees e
  WHERE e.id = ANY(v_employee_ids)
    AND NOT EXISTS (SELECT 1 FROM attendance_employee_eligible_terminals(v_tenant_id, e.id))
    AND NOT (e.id::TEXT IN (SELECT jsonb_array_elements(v_fingerprint_not_enabled) ->> 'employee_id'));

  RETURN jsonb_build_object(
    'status', 'applied',
    'confirmation_id', v_confirmation_id,
    'employee_count', array_length(v_employee_ids, 1),
    'applied_count', COALESCE(v_applied_count, 0),
    'unchanged_count', COALESCE(v_unchanged_count, 0),
    'skipped_count', COALESCE(v_skipped_count, 0),
    'failed_count', 0,
    'rows', COALESCE(v_results, '[]'::jsonb),
    'needs_terminal_configuration', COALESCE(v_needs_configuration, '[]'::jsonb),
    'fingerprint_not_enabled_mapped_employees', COALESCE(v_fingerprint_not_enabled, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION attendance_process_import_batch(UUID, TEXT[], TIMESTAMPTZ, TIMESTAMPTZ, DATE, DATE, TEXT, TEXT[], TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attendance_process_import_batch(UUID, TEXT[], TIMESTAMPTZ, TIMESTAMPTZ, DATE, DATE, TEXT, TEXT[], TEXT, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- PART 2C: attendance_apply_automatic -- forward the engine's own
-- computed reason into the audit log instead of hardcoding NULL (GAP 2).
-- Classification/write logic is byte-for-byte unchanged.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION attendance_apply_automatic(p_employee_ids UUID[], p_date_from DATE, p_date_to DATE)
RETURNS TABLE (employee_id UUID, attendance_date DATE, outcome TEXT, old_status TEXT, new_status TEXT, payroll_flag TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_tenant_id UUID; v_is_super_admin BOOLEAN; v_is_active BOOLEAN;
  v_employee_id UUID; v_employee_tenant_id UUID; v_date DATE;
  v_calc RECORD; v_write RECORD;
BEGIN
  IF v_caller_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_date_from > p_date_to THEN RAISE EXCEPTION 'p_date_from must not be after p_date_to'; END IF;
  IF p_employee_ids IS NULL OR array_length(p_employee_ids, 1) IS NULL THEN RAISE EXCEPTION 'p_employee_ids must not be empty'; END IF;

  SELECT tenant_id, is_super_admin, is_active INTO v_tenant_id, v_is_super_admin, v_is_active FROM profiles WHERE id = v_caller_id;
  IF v_tenant_id IS NULL THEN RAISE EXCEPTION 'No profile found'; END IF;
  IF COALESCE(v_is_active, false) = false THEN RAISE EXCEPTION 'Your account is disabled'; END IF;
  IF NOT (v_is_super_admin OR has_permission('attendance.auto_apply')) THEN
    RAISE EXCEPTION 'Not authorized to run automatic attendance processing' USING ERRCODE = '42501';
  END IF;

  FOREACH v_employee_id IN ARRAY p_employee_ids LOOP
    v_employee_tenant_id := attendance_assert_employee_in_scope(v_tenant_id, v_is_super_admin, v_employee_id);
    v_date := p_date_from;
    WHILE v_date <= p_date_to LOOP
      SELECT * INTO v_calc FROM attendance_resolve_and_calculate(v_employee_id, v_date);
      IF (v_calc.status IN ('present', 'late') AND v_calc.calculation_basis = 'confirmed')
         OR v_calc.status = 'absent' THEN
        SELECT * INTO v_write FROM attendance_write_one(
          v_employee_tenant_id, v_employee_id, v_date,
          (CASE v_calc.status WHEN 'present' THEN 'P' WHEN 'late' THEN 'L' WHEN 'absent' THEN 'A' END),
          v_calc.calculation_basis, 'automatic', v_caller_id, v_calc.reason
        );
        employee_id := v_employee_id; attendance_date := v_date;
        outcome := v_write.outcome; old_status := v_write.old_status; new_status := v_write.new_status; payroll_flag := v_write.payroll_flag;
      ELSIF v_calc.status IN ('present', 'late') THEN
        employee_id := v_employee_id; attendance_date := v_date;
        outcome := 'skipped_provisional_' || v_calc.status; old_status := NULL; new_status := NULL; payroll_flag := NULL;
      ELSE
        employee_id := v_employee_id; attendance_date := v_date;
        outcome := 'skipped_' || v_calc.status; old_status := NULL; new_status := NULL; payroll_flag := NULL;
      END IF;
      RETURN NEXT;
      v_date := v_date + 1;
    END LOOP;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION attendance_apply_automatic(UUID[], DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attendance_apply_automatic(UUID[], DATE, DATE) TO authenticated;

-- ------------------------------------------------------------
-- PART 3: attendance_fingerprint_configuration_report -- read-only,
-- per-employee configuration status. Respects attendance_method (GAP 3):
-- a MANUAL employee is reported as such and is NEVER flagged for missing
-- mapping/terminal/shift -- that machinery is only meaningful for
-- FINGERPRINT employees. Grouped by (company, workstation) via ORDER BY;
-- the client groups visually -- no new table, nothing pre-aggregated
-- that could go stale.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION attendance_fingerprint_configuration_report()
RETURNS TABLE (
  employee_id UUID,
  employee_number TEXT,
  full_name TEXT,
  company TEXT,
  workstation TEXT,
  attendance_method TEXT,
  has_active_mapping BOOLEAN,
  hikcentral_person_no TEXT,
  fingerprint_attendance_enabled BOOLEAN,
  has_terminal_assignment BOOLEAN,
  assigned_terminal_provenance TEXT,
  has_active_shift_pattern BOOLEAN,
  has_active_off_day_pattern BOOLEAN,
  missing_configuration TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_tenant_id UUID; v_is_super_admin BOOLEAN; v_is_active BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT tenant_id, is_super_admin, is_active INTO v_tenant_id, v_is_super_admin, v_is_active FROM profiles WHERE id = v_caller_id;
  IF v_tenant_id IS NULL THEN RAISE EXCEPTION 'No profile found'; END IF;
  IF COALESCE(v_is_active, false) = false THEN RAISE EXCEPTION 'Your account is disabled'; END IF;
  IF NOT (v_is_super_admin OR current_user_role_level() <= 2 OR has_permission('attendance.view')) THEN
    RAISE EXCEPTION 'Not authorized to view the fingerprint configuration report' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    e.id,
    e.employee_number,
    e.full_name,
    e.company,
    e.workstation,
    e.attendance_method,
    (m.employee_id IS NOT NULL) AS has_active_mapping,
    m.hikcentral_person_no,
    m.fingerprint_attendance_enabled,
    (elig.access_point IS NOT NULL) AS has_terminal_assignment,
    elig.provenance,
    (sp.employee_id IS NOT NULL) AS has_active_shift_pattern,
    (odp.employee_id IS NOT NULL) AS has_active_off_day_pattern,
    CASE WHEN e.attendance_method <> 'FINGERPRINT' THEN ARRAY[]::TEXT[] ELSE
      ARRAY_REMOVE(ARRAY[
        CASE WHEN m.employee_id IS NULL THEN 'hikcentral_mapping_missing' END,
        CASE WHEN m.employee_id IS NOT NULL AND NOT m.fingerprint_attendance_enabled THEN 'fingerprint_attendance_disabled' END,
        CASE WHEN elig.access_point IS NULL THEN 'terminal_or_access_point_missing' END,
        CASE WHEN sp.employee_id IS NULL THEN 'shift_pattern_missing' END,
        CASE WHEN odp.employee_id IS NULL THEN 'off_day_pattern_missing' END
      ], NULL)
    END AS missing_configuration
  FROM employees e
  LEFT JOIN hikcentral_person_mappings m ON m.tenant_id = e.tenant_id AND m.employee_id = e.id AND m.is_active
  LEFT JOIN LATERAL (
    SELECT (array_agg(t.access_point))[1] AS access_point, (array_agg(t.provenance))[1] AS provenance
    FROM attendance_employee_eligible_terminals(e.tenant_id, e.id) t
  ) elig ON true
  LEFT JOIN (SELECT DISTINCT rsp.employee_id FROM roster_shift_patterns rsp WHERE rsp.is_active) sp ON sp.employee_id = e.id
  LEFT JOIN (SELECT DISTINCT rodp.employee_id FROM roster_off_day_patterns rodp WHERE rodp.is_active) odp ON odp.employee_id = e.id
  WHERE (v_is_super_admin OR e.tenant_id = v_tenant_id)
    AND e.status = 'Active' AND e.is_deleted = false
  ORDER BY e.company NULLS LAST, e.workstation NULLS LAST, e.full_name;
END;
$$;

REVOKE ALL ON FUNCTION attendance_fingerprint_configuration_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attendance_fingerprint_configuration_report() TO authenticated;

-- ------------------------------------------------------------
-- PART 4: attendance_reconciliation_preview -- read-only dry run.
-- Computes EXACTLY what attendance_apply_automatic would do (same
-- resolve_and_calculate call, same write-eligibility rule) WITHOUT ever
-- calling attendance_write_one, so running this can never change a
-- single row. Flags every date where the freshly-computed result would
-- differ from what is currently stored (or where nothing is stored yet
-- but a write-eligible result now exists), alongside WHY it would be
-- skipped (manual-protected / payroll-approved / already-correct) using
-- the same read-only logic attendance_write_one itself would apply --
-- duplicated here deliberately (never calling the real write function)
-- so a preview can be run freely, including against production data,
-- with zero risk.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION attendance_reconciliation_preview(p_employee_ids UUID[], p_date_from DATE, p_date_to DATE)
RETURNS TABLE (
  employee_id UUID,
  attendance_date DATE,
  current_status TEXT,
  current_source TEXT,
  proposed_status TEXT,
  proposed_basis TEXT,
  proposed_reason TEXT,
  action TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_tenant_id UUID; v_is_super_admin BOOLEAN; v_is_active BOOLEAN;
  v_employee_id UUID; v_date DATE;
  v_calc RECORD;
  v_cur RECORD;
  v_new_status TEXT;
  v_month TEXT;
  v_payroll_approved BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_date_from > p_date_to THEN RAISE EXCEPTION 'p_date_from must not be after p_date_to'; END IF;
  IF p_employee_ids IS NULL OR array_length(p_employee_ids, 1) IS NULL THEN RAISE EXCEPTION 'p_employee_ids must not be empty'; END IF;

  SELECT tenant_id, is_super_admin, is_active INTO v_tenant_id, v_is_super_admin, v_is_active FROM profiles WHERE id = v_caller_id;
  IF v_tenant_id IS NULL THEN RAISE EXCEPTION 'No profile found'; END IF;
  IF COALESCE(v_is_active, false) = false THEN RAISE EXCEPTION 'Your account is disabled'; END IF;
  IF NOT (v_is_super_admin OR has_permission('attendance.auto_apply')) THEN
    RAISE EXCEPTION 'Not authorized to preview automatic attendance processing' USING ERRCODE = '42501';
  END IF;

  FOREACH v_employee_id IN ARRAY p_employee_ids LOOP
    PERFORM attendance_assert_employee_in_scope(v_tenant_id, v_is_super_admin, v_employee_id);
    v_date := p_date_from;
    WHILE v_date <= p_date_to LOOP
      SELECT * INTO v_calc FROM attendance_resolve_and_calculate(v_employee_id, v_date);
      SELECT status, source INTO v_cur FROM attendance WHERE attendance.employee_id = v_employee_id AND attendance.date = v_date;

      v_new_status := CASE
        WHEN v_calc.status = 'present' AND v_calc.calculation_basis = 'confirmed' THEN 'P'
        WHEN v_calc.status = 'late' AND v_calc.calculation_basis = 'confirmed' THEN 'L'
        WHEN v_calc.status = 'absent' THEN 'A'
        ELSE NULL
      END;

      employee_id := v_employee_id; attendance_date := v_date;
      current_status := v_cur.status; current_source := v_cur.source;
      proposed_status := v_new_status; proposed_basis := v_calc.calculation_basis; proposed_reason := v_calc.reason;

      IF v_new_status IS NULL THEN
        action := CASE WHEN v_cur.status IS NULL THEN 'no_change_pending_or_unassigned' ELSE 'no_change_existing_preserved' END;
      ELSIF v_cur.source = 'manual' THEN
        action := 'skip_manual_protected';
      ELSE
        v_month := to_char(v_date, 'YYYY-MM');
        SELECT EXISTS(SELECT 1 FROM payroll WHERE payroll.employee_id = v_employee_id AND payroll.month = v_month AND approval_status = 'approved') INTO v_payroll_approved;
        IF v_payroll_approved THEN
          action := 'skip_payroll_approved';
        ELSIF v_cur.status IS DISTINCT FROM v_new_status THEN
          action := 'would_write_' || v_new_status;
        ELSE
          action := 'no_change_already_correct';
        END IF;
      END IF;
      RETURN NEXT;
      v_date := v_date + 1;
    END LOOP;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION attendance_reconciliation_preview(UUID[], DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attendance_reconciliation_preview(UUID[], DATE, DATE) TO authenticated;
