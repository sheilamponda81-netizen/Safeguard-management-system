-- ============================================================
-- MIGRATION: Re-apply the MANUAL attendance-method gate on top of
-- 20261207000000's premature-absence evidence guard.
-- Date: 2026-12-07 (follow-up, same day)
-- ============================================================
--
-- ROOT CAUSE of the CI failures investigated at length on PR #82:
-- 20261207000000 (a separate, already-merged production hotfix for the
-- November 27 premature-absence incident -- the same incident this
-- engagement originally diagnosed) redefines attendance_resolve_and_
-- calculate from "exact production definitions... changing ONLY
-- temporal evidence checks" -- i.e. the PRE-attendance_method version,
-- since that PR branched before attendance_method existed. Its author
-- had no way to know about this PR's work. Because GitHub Actions
-- tests this PR's merge into main, and 20261207000000 sorts after
-- every migration in this PR, its definition silently won and dropped
-- the MANUAL short-circuit entirely -- never a bug in that code or in
-- 20261206010000's own logic (both were verified correct independently
-- any number of times; the function actually executing in CI simply
-- wasn't either one).
--
-- This migration reconciles both: starts from 20261207000000's latest
-- attendance_resolve_and_calculate body (preserving its coverage-
-- confirmed-before-shift-end guard in full) and re-inserts the MANUAL
-- short-circuit from 20261206010000 at the same point as before --
-- immediately after the off/unassigned check, before any mapping,
-- event, or coverage lookup. attendance_engine_calculate and
-- attendance_coverage_explain are untouched here; 20261207000000's
-- fixes to those stand as-is.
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

  -- MANUAL gate (20261206010000, re-applied here after the merge with
  -- 20261207000000): a MANUAL employee is never automatically
  -- processed, full stop. Returned directly -- no call into
  -- attendance_engine_calculate, so no branch of its logic can ever
  -- turn this into present/late/absent.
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
              -- 20261207000000: coverage cannot certify a shift that had not finished when it was confirmed.
              AND c.confirmed_at >= v_checkout_window_end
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
              AND c2.confirmed_at >= v_checkout_window_end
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
