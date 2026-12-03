-- ============================================================
-- MIGRATION: Make employees.attendance_method authoritative at the
-- engine's one real write boundary; correct the backfill to
-- distinguish intended method from configuration readiness; fold the
-- ambiguity signal into the existing fingerprint configuration report;
-- fix its permission check.
-- Date: 2026-12-06
-- ============================================================
--
-- REVISION of 20261205000000, per explicit review correction (same PR,
-- before merge) -- confirmed live, read-only, against safeguard-final:
--
-- GAP CLOSED (the reviewer's core concern): attendance_method
-- (20261205000000) was purely a reporting label -- the engine never
-- read it, so an employee marked MANUAL with a fully-configured active
-- mapping could still be automatically processed, including to Absent.
-- PART 1 below closes this at the ONE place it needs closing: every
-- automatic attendance write in this schema flows through exactly one
-- status-computing function (attendance_resolve_and_calculate) and
-- exactly one write function (attendance_apply_automatic, which always
-- calls the former first) -- confirmed by grepping every caller of
-- attendance_write_one(...'automatic'...) across every migration: there
-- is only the one, inside attendance_apply_automatic. Gating inside
-- attendance_resolve_and_calculate therefore covers every current
-- orchestrator (attendance_process_import_batch, any future
-- reconciliation-apply) structurally, not by convention.
--
-- CORRECTION 1 (reviewer's point 1): confirm_hikcentral_person_mappings
-- is NOT touched by this migration. Confirming identity is not the same
-- decision as authorizing automatic, payroll-affecting attendance --
-- only the existing, explicit "Enable fingerprint attendance" action
-- (set_fingerprint_attendance_enabled) establishes FINGERPRINT intent.
--
-- CORRECTION 2 (reviewer's point 2): 20261205000000's backfill set
-- attendance_method = 'FINGERPRINT' for every actively-mapped employee,
-- including the 21 (of 62) who are both currently ineligible for
-- automatic processing (disabled, no terminal) AND have never once
-- produced an automatic attendance row -- no evidence of fingerprint
-- intent at all. PART 2 below corrects exactly these 21 back to MANUAL
-- (confirmed via a fresh read-only count against safeguard-final run as
-- part of this review) while explicitly PRESERVING FINGERPRINT for the
-- other 41 (also currently disabled/ineligible, but WITH historical
-- automatic attendance -- real evidence they were genuinely processed
-- before, most likely victims of 20261202's conservative, history-blind
-- backfill, "some may have lost configuration during a transition" per
-- the reviewer). This distinguishes INTENDED method (does real evidence
-- exist that this person is a fingerprint employee) from CONFIGURATION
-- READINESS (is their config complete enough to process them right
-- now) -- two different questions, both already answered correctly
-- elsewhere (attendance_employee_eligible_terminals for readiness;
-- here, for intent).
--
-- The 41 are NOT reactivated by this migration -- they stay exactly as
-- ineligible as they are today (fingerprint_attendance_enabled is
-- untouched). They are simply correctly LABELED, so (a) the existing
-- "Enable fingerprint attendance" button, when an administrator
-- eventually clicks it for them, needs no second action to also fix
-- their method, and (b) the report below can tell "disabled fingerprint
-- employee, needs reactivation" apart from "possibly never a fingerprint
-- employee at all, needs a human decision" instead of conflating both
-- as one undifferentiated "needs setup" bucket.
--
-- Exact counts confirmed live, read-only, this review (1,380 active
-- employees): 1,209 never mapped (MANUAL, unambiguous, untouched) + 109
-- mapped and currently eligible (FINGERPRINT, untouched) + 41 mapped,
-- currently ineligible, WITH historical automatic attendance
-- (FINGERPRINT, preserved by this migration) + 21 mapped, currently
-- ineligible, WITHOUT any historical automatic attendance (corrected
-- MANUAL by this migration, flagged ambiguous in the report).
--
-- CORRECTION 3 (reviewer's point 1, applied to the enable action):
-- set_fingerprint_attendance_enabled(ids, true) now ALSO sets
-- attendance_method = 'FINGERPRINT' for the same employees, in the same
-- transaction, audited the same way the flag change itself already is.
-- This is the one and only place attendance_method is ever set to
-- FINGERPRINT by anything other than this migration's own one-time
-- correction -- an explicit action an administrator is already taking,
-- through the existing control, respecting its existing permission
-- (attendance.map_hikcentral_persons, unchanged). Disabling
-- (p_enabled = false) does NOT revert attendance_method -- disabling
-- only pauses the shared-site fallback, it is not itself a declaration
-- that someone is newly manual; reclassifying to MANUAL remains a
-- distinct, explicit decision an administrator makes by hand (via the
-- employees table, as today -- no new control is introduced here).
--
-- CORRECTION 4 (reviewer's point 9): attendance_fingerprint_
-- configuration_report's own authorization check accepted attendance
-- .view but not attendance.map_hikcentral_persons, inconsistent with
-- the UI surface that will show it (the existing Person Mapping page,
-- already gated on attendance.map_hikcentral_persons) -- fixed.
-- ============================================================

-- ------------------------------------------------------------
-- PART 1: the one engine gate. Same signature, same return shape as
-- 20261202000000's definition -- the ONLY change is the new check
-- immediately after the shift is resolved, before anything else (any
-- mapping, any event, any coverage) is even looked at.
-- ------------------------------------------------------------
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

  -- NEW (instruction #2/#4, this round): a MANUAL employee is never
  -- automatically processed, full stop -- not Present, not Late, not
  -- Absent, regardless of any mapping, terminal, or coverage
  -- confirmation that might otherwise exist for them. Routed through
  -- the EXACT SAME path as "no mapping at all" (coverage stays
  -- 'insufficient'), so this can only ever resolve to Pending -- the
  -- engine's own existing fallback, never a new state.
  IF v_attendance_method = 'MANUAL' THEN
    RETURN QUERY SELECT * FROM attendance_engine_calculate(p_shift_date, v_resolved_shift, NULL, 'insufficient', NULL, clock_timestamp());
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

-- ------------------------------------------------------------
-- PART 2: correct the backfill -- reclassify back to MANUAL only the
-- employees 20261205000000 over-classified: an active mapping, NOT
-- currently eligible for automatic processing, and NO historical
-- automatic attendance evidence at all. Idempotent (safe to re-run):
-- only ever touches rows currently 'FINGERPRINT' that fail this
-- evidence test, so running it twice is a no-op the second time.
-- ------------------------------------------------------------
UPDATE employees e
SET attendance_method = 'MANUAL'
WHERE e.attendance_method = 'FINGERPRINT'
  AND NOT EXISTS (SELECT 1 FROM attendance_employee_eligible_terminals(e.tenant_id, e.id))
  AND NOT EXISTS (
    SELECT 1 FROM attendance a WHERE a.employee_id = e.id AND a.source = 'automatic'
  );

-- ------------------------------------------------------------
-- PART 3: set_fingerprint_attendance_enabled -- additive sync of
-- attendance_method to 'FINGERPRINT' ONLY when enabling (p_enabled =
-- true), in the same transaction, same CTE shape, same audit_logs
-- write. Disabling is deliberately NOT symmetric -- see header
-- CORRECTION 3.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_fingerprint_attendance_enabled(p_employee_ids UUID[], p_enabled BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller_email TEXT;
  v_matched INTEGER := 0;
  v_changed INTEGER := 0;
  v_method_synced INTEGER := 0;
BEGIN
  IF v_caller_id IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF p_employee_ids IS NULL OR array_length(p_employee_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'p_employee_ids must not be empty' USING ERRCODE = '22023';
  END IF;
  IF p_enabled IS NULL THEN RAISE EXCEPTION 'p_enabled is required' USING ERRCODE = '22023'; END IF;

  v_caller_email := auth.email();

  WITH before AS (
    SELECT id, employee_id, tenant_id, fingerprint_attendance_enabled AS old_enabled
    FROM hikcentral_person_mappings
    WHERE employee_id = ANY(p_employee_ids)
      AND tenant_id = get_current_tenant_id()
      AND is_active
  ),
  touched AS (
    UPDATE hikcentral_person_mappings m
    SET fingerprint_attendance_enabled = p_enabled
    WHERE m.id IN (SELECT id FROM before)
    RETURNING m.id
  ),
  audited AS (
    INSERT INTO audit_logs (tenant_id, user_id, user_email, action, entity_type, entity_id, old_data, new_data)
    SELECT
      b.tenant_id,
      v_caller_id,
      v_caller_email,
      CASE WHEN p_enabled THEN 'ENABLE_FINGERPRINT_ATTENDANCE' ELSE 'DISABLE_FINGERPRINT_ATTENDANCE' END,
      'hikcentral_person_mapping',
      b.employee_id::text,
      jsonb_build_object('fingerprint_attendance_enabled', b.old_enabled),
      jsonb_build_object(
        'fingerprint_attendance_enabled', p_enabled,
        'mapping_id', b.id,
        'batch_employee_count', array_length(p_employee_ids, 1),
        'is_bulk', array_length(p_employee_ids, 1) > 1
      )
    FROM before b
    JOIN touched t ON t.id = b.id
    WHERE b.old_enabled IS DISTINCT FROM p_enabled
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM touched), (SELECT count(*) FROM audited) INTO v_matched, v_changed;

  -- NEW: explicit FINGERPRINT-intent sync, enabling direction only.
  IF p_enabled THEN
    WITH synced AS (
      UPDATE employees e
      SET attendance_method = 'FINGERPRINT'
      WHERE e.id = ANY(p_employee_ids)
        AND e.tenant_id = get_current_tenant_id()
        AND e.attendance_method = 'MANUAL'
        AND EXISTS (
          SELECT 1 FROM hikcentral_person_mappings m
          WHERE m.employee_id = e.id AND m.tenant_id = e.tenant_id AND m.is_active
        )
      RETURNING e.id
    )
    SELECT count(*) FROM synced INTO v_method_synced;
  END IF;

  RETURN jsonb_build_object('enabled', p_enabled, 'updated_count', v_matched, 'changed_count', v_changed, 'attendance_method_synced_count', COALESCE(v_method_synced, 0));
END;
$$;

REVOKE ALL ON FUNCTION set_fingerprint_attendance_enabled(UUID[], BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_fingerprint_attendance_enabled(UUID[], BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- PART 4: attendance_fingerprint_configuration_report -- fixes
-- CORRECTION 4's permission gap, and adds is_ambiguous: true for
-- exactly the employees PART 2 identifies (MANUAL, but with an active
-- mapping and no own-terminal/eligibility story at all) -- never
-- inferred client-side, computed the same way PART 2 computed it.
-- ------------------------------------------------------------
-- Adding is_ambiguous changes the RETURNS TABLE column list, which
-- Postgres does not allow via a bare CREATE OR REPLACE (see e.g.
-- 20261201000000's own "DROP+CREATE... not a CREATE OR REPLACE-
-- compatible change" precedent) -- drop first, same as that migration did.
DROP FUNCTION IF EXISTS attendance_fingerprint_configuration_report();

CREATE FUNCTION attendance_fingerprint_configuration_report()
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
  is_ambiguous BOOLEAN,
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
  -- FIX (CORRECTION 4): attendance.map_hikcentral_persons now also
  -- suffices, matching the existing Person Mapping page's own gate
  -- (canMap), where this data is actually surfaced.
  -- NEW BUGFIX (found while testing this exact round's permission fix):
  -- bare `current_user_role_level() <= 2` is NULL for any functional-
  -- role account (role_level is NULL by design for those -- they use
  -- `role` + role_permissions instead), and `false OR NULL` is NULL, not
  -- false -- `IF NOT (NULL) THEN` never raises, silently authorizing
  -- ANY active profile regardless of actual permissions. Wrapped in
  -- COALESCE(..., 999) so a functional-role account's role_level
  -- genuinely evaluates to false here, same as it should.
  IF NOT (v_is_super_admin OR COALESCE(current_user_role_level(), 999) <= 2 OR has_permission('attendance.view') OR has_permission('attendance.map_hikcentral_persons')) THEN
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
    (
      e.attendance_method = 'MANUAL' AND m.employee_id IS NOT NULL AND elig.access_point IS NULL
    ) AS is_ambiguous,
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
