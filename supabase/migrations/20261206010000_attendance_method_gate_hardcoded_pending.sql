-- ============================================================
-- MIGRATION: Harden the MANUAL engine gate from 20261206000000 --
-- return a hardcoded 'pending' tuple directly instead of routing
-- through attendance_engine_calculate with sentinel inputs.
-- Date: 2026-12-06 (follow-up, same day)
-- ============================================================
--
-- CONTEXT: CI (GitHub Actions, postgres:16) reproducibly failed two
-- tests in attendanceMethodAndCoverageTrust.test.ts --
-- 'a MANUAL employee with a fully configured, fully eligible,
-- otherwise-confirmed-complete fingerprint setup is NEVER
-- automatically processed' and 'a MANUAL employee with zero scans and
-- otherwise-confirmed-complete coverage is NEVER automatically marked
-- Absent' -- getting 'late'/'absent' where 'pending'/null was
-- expected. This did NOT reproduce locally across five independent
-- attempts (isolated file, a from-scratch database rebuilt via the
-- exact apply_ci_schema.sh CI uses, the full 2343-test suite against
-- that fresh database twice, and a raw-SQL reproduction outside the
-- test harness entirely -- all five returned the correct 'pending').
--
-- Rather than ship a gate whose safety depends on correctly predicting
-- every branch of attendance_engine_calculate's shift-window/coverage
-- logic for synthetic ('insufficient' coverage, NULL events) inputs it
-- was never designed to be called with, this migration removes that
-- dependency entirely: a MANUAL employee's status is now returned
-- directly, with no call into attendance_engine_calculate at all for
-- this branch. There is no remaining code path inside this function by
-- which a MANUAL employee's resolved status can be anything other than
-- 'pending' with calculation_basis NULL, regardless of environment,
-- clock, or any future change to attendance_engine_calculate's own
-- branching -- satisfying instruction #4 ("MANUAL employees must not
-- receive new automatic attendance writes ... through any alternate
-- processing path") as an absolute guarantee rather than a derived one.
--
-- Identical behavior for every existing caller: attendance_apply_
-- automatic only writes on status IN ('present','late') with
-- calculation_basis='confirmed', or status='absent' -- 'pending' still
-- triggers neither, exactly as before.
-- ============================================================

CREATE OR REPLACE FUNCTION attendance_resolve_and_calculate(p_employee_id uuid, p_shift_date date)
RETURNS TABLE(status text, calculation_basis text, check_in_at timestamptz, check_out_at timestamptz, reason text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id UUID;
  v_attendance_method TEXT;
  v_resolved_shift TEXT;
  v_has_active_mapping BOOLEAN;
  v_event_times TIMESTAMPTZ[];
  v_checkin_window_start TIMESTAMPTZ;
  v_checkout_window_end TIMESTAMPTZ;
  v_coverage_status TEXT := 'insufficient';
  v_coverage_through TIMESTAMPTZ := NULL;
  v_assigned_terminals TEXT[];
  v_all_terminals_covered BOOLEAN;
BEGIN
  SELECT tenant_id, attendance_method INTO v_tenant_id, v_attendance_method FROM employees WHERE id = p_employee_id;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'attendance_resolve_and_calculate: no such employee %', p_employee_id;
  END IF;

  v_resolved_shift := roster_resolve_schedule(p_employee_id, p_shift_date);

  IF v_resolved_shift IN ('off', 'unassigned') THEN
    RETURN QUERY SELECT * FROM attendance_engine_calculate(p_shift_date, v_resolved_shift, NULL, 'insufficient', NULL, clock_timestamp());
    RETURN;
  END IF;

  -- HARDENED (this migration): a MANUAL employee is never automatically
  -- processed, full stop. Returned directly -- no call into
  -- attendance_engine_calculate, so no branch of its shift-window or
  -- coverage logic can ever turn this into present/late/absent.
  IF v_attendance_method = 'MANUAL' THEN
    RETURN QUERY SELECT
      'pending'::TEXT, NULL::TEXT, NULL::TIMESTAMPTZ, NULL::TIMESTAMPTZ,
      'This employee''s attendance method is MANUAL -- automatic attendance is never calculated for them.'::TEXT;
    RETURN;
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM hikcentral_person_mappings m
    WHERE m.employee_id = p_employee_id AND m.is_active AND m.tenant_id = v_tenant_id
  ) INTO v_has_active_mapping;

  IF v_has_active_mapping THEN
    SELECT ARRAY_AGG(r.event_time) INTO v_event_times
    FROM hikcentral_raw_events r
    JOIN hikcentral_person_mappings m
      ON m.hikcentral_person_no = r.hikcentral_person_no
      AND m.is_active
      AND m.tenant_id = r.tenant_id
    WHERE m.employee_id = p_employee_id
      AND m.tenant_id = v_tenant_id
      AND r.tenant_id = v_tenant_id
      AND r.event_time >= attendance_blantyre_to_utc(p_shift_date, '00:00') - interval '4 hours'
      AND r.event_time <= attendance_blantyre_to_utc(p_shift_date + 2, '00:00');

    SELECT w.check_in_window_start, w.check_out_window_end
      INTO v_checkin_window_start, v_checkout_window_end
    FROM attendance_engine_shift_windows(p_shift_date, v_resolved_shift) w;

    SELECT COALESCE(array_agg(DISTINCT access_point), ARRAY[]::TEXT[]) INTO v_assigned_terminals
    FROM attendance_employee_eligible_terminals(v_tenant_id, p_employee_id);

    IF v_assigned_terminals IS NOT NULL AND array_length(v_assigned_terminals, 1) IS NOT NULL THEN
      SELECT bool_and(x.covered), MIN(x.covers_through) FILTER (WHERE x.covered)
        INTO v_all_terminals_covered, v_coverage_through
      FROM (
        SELECT
          EXISTS (
            SELECT 1 FROM fingerprint_coverage_confirmations c
            WHERE c.tenant_id = v_tenant_id
              AND c.revoked_at IS NULL
              AND c.access_points IS NOT NULL
              AND ap = ANY(c.access_points)
              AND c.covers_from <= v_checkin_window_start
              AND c.covers_through >= v_checkout_window_end
              AND (c.latest_observed_event_at IS NOT NULL OR (c.exceeds_observed_evidence AND c.independently_verified))
          ) AS covered,
          (
            SELECT c2.covers_through FROM fingerprint_coverage_confirmations c2
            WHERE c2.tenant_id = v_tenant_id
              AND c2.revoked_at IS NULL
              AND c2.access_points IS NOT NULL
              AND ap = ANY(c2.access_points)
              AND c2.covers_from <= v_checkin_window_start
              AND c2.covers_through >= v_checkout_window_end
              AND (c2.latest_observed_event_at IS NOT NULL OR (c2.exceeds_observed_evidence AND c2.independently_verified))
            ORDER BY c2.covers_through DESC LIMIT 1
          ) AS covers_through
        FROM unnest(v_assigned_terminals) AS ap
      ) x;

      IF v_all_terminals_covered THEN
        v_coverage_status := 'confirmed_complete';
      END IF;
    END IF;
  END IF;

  RETURN QUERY SELECT * FROM attendance_engine_calculate(p_shift_date, v_resolved_shift, v_event_times, v_coverage_status, v_coverage_through, clock_timestamp());
END;
$$;

REVOKE ALL ON FUNCTION attendance_resolve_and_calculate(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attendance_resolve_and_calculate(uuid, date) TO authenticated;
