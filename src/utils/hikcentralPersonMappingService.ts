// HikCentral Attendance MVP -- Phase 2: Person Mapping data access.
//
// All counts/classifications shown by the Person Mapping page are
// derived from LIVE data fetched here, never hardcoded -- see
// hikcentralPersonMapping.ts for the pure classification logic this
// feeds into. Follows the same patterns already established by
// hikcentralImportService.ts (never-throws, discriminated-outcome RPC
// wrapper) and the rest of this app's direct supabase.from() queries.
import { supabase } from '../lib/supabase';
import { fetchAllPages } from './employeeBatchFetch';
import {
  IdentifiedRawEventRow,
  EmployeeLite,
  ActiveMappingRow,
} from './hikcentralPersonMapping';

/**
 * Every identified (non-blank Person No.) raw event for the caller's
 * tenant. Anonymous events are deliberately never fetched here -- this
 * function's result can never produce a mappable identity for one.
 *
 * PRODUCTION HOTFIX (Person Mapping pagination defect): this was a
 * single unpaginated query -- the exact same PostgREST 1,000-row-cap
 * silent-truncation risk already fixed for every sibling query in this
 * file (fetchActiveNonDeletedEmployees / fetchAllEmployeesById /
 * fetchActiveHikCentralPersonMappings) and across the rest of the app.
 * Confirmed in production: this tenant has 8,138 identified raw-event
 * rows spanning 185 distinct Person Nos., but the unpaginated query
 * returned only whichever ~1,000 rows PostgREST's default cap allowed
 * through -- 18 distinct Person Nos. in practice, hiding 167 real
 * identities from the Person Mapping page entirely (they were never
 * fetched, not merely mis-classified). fetchAllPages() (same pattern as
 * every sibling fix in this file) pages through `.range()`, ordered by
 * `id` (this table's own UUID primary key -- a stable, unique
 * tie-breaker so no page boundary can skip or duplicate a row) until
 * the server's own exact count is fully met. Purely additive to the
 * existing filter (identified, non-blank Person No.) and RLS (tenant
 * isolation unchanged, enforced server-side exactly as before) -- no
 * raw event is altered, no mapping is created or changed, and nothing
 * here touches attendance calculation.
 */
export async function fetchIdentifiedRawEvents(): Promise<IdentifiedRawEventRow[]> {
  const rows = await fetchAllPages<{
    id: string;
    hikcentral_person_no: string;
    first_name: string | null;
    last_name: string | null;
    access_point: string | null;
    event_time: string;
  }>((rangeFrom, rangeTo, withExactCount) => {
    const columns = 'id, hikcentral_person_no, first_name, last_name, access_point, event_time';
    const q = withExactCount
      ? supabase.from('hikcentral_raw_events').select(columns, { count: 'exact' })
      : supabase.from('hikcentral_raw_events').select(columns);
    return q
      .not('hikcentral_person_no', 'is', null)
      .neq('hikcentral_person_no', '')
      .order('id')
      .range(rangeFrom, rangeTo);
  });
  return rows.map((row) => ({
    hikcentralPersonNo: row.hikcentral_person_no,
    firstName: row.first_name,
    lastName: row.last_name,
    accessPoint: row.access_point,
    eventTimeIso: row.event_time,
  }));
}

/** Count of anonymous (null/blank Person No.) successful raw events -- informational only, never enters mapping. */
export async function fetchAnonymousEventCount(): Promise<number> {
  const { count, error } = await supabase
    .from('hikcentral_raw_events')
    .select('id', { count: 'exact', head: true })
    .or('hikcentral_person_no.is.null,hikcentral_person_no.eq.');
  if (error) throw error;
  return count ?? 0;
}

interface EmployeeLiteRow {
  id: string;
  employee_number: string;
  full_name: string;
  workstation: string | null;
  status: string | null;
  is_deleted: boolean | null;
}

const EMPLOYEE_LITE_COLUMNS = 'id, employee_number, full_name, workstation, status, is_deleted';

function toEmployeeLite(row: EmployeeLiteRow): EmployeeLite {
  return {
    id: row.id,
    employeeNumber: row.employee_number,
    fullName: row.full_name,
    workstation: row.workstation,
    status: row.status,
    isDeleted: row.is_deleted,
  };
}

export async function fetchActiveNonDeletedEmployees(): Promise<EmployeeLite[]> {
  // PRODUCTION HOTFIX: was a single unpaginated query -- PostgREST's
  // 1000-row cap silently truncated the Active employee population
  // (already past 1000), meaning some employees' real fingerprint scans
  // could never be matched against this candidate pool. fetchAllPages()
  // (see Employees.tsx's identical fix) pages through `.range()` until
  // the server's own exact count is fully met. `id` is a unique,
  // deterministic order for stable page boundaries.
  const rows = await fetchAllPages<EmployeeLiteRow>((rangeFrom, rangeTo, withExactCount) => {
    const q = withExactCount
      ? supabase.from('employees').select(EMPLOYEE_LITE_COLUMNS, { count: 'exact' })
      : supabase.from('employees').select(EMPLOYEE_LITE_COLUMNS);
    return q
      .eq('status', 'Active')
      .or('is_deleted.is.null,is_deleted.eq.false')
      .order('id')
      .range(rangeFrom, rangeTo);
  });
  return rows.map(toEmployeeLite);
}

/**
 * ALL employees (not just active/non-deleted) keyed by id, for display
 * purposes only (e.g. the Mapped view must still show an employee whose
 * status later changed) -- never used as a candidate pool for new
 * matches, which always uses fetchActiveNonDeletedEmployees() above.
 */
export async function fetchAllEmployeesById(): Promise<Map<string, EmployeeLite>> {
  // PRODUCTION HOTFIX: was a single unpaginated query -- PostgREST's
  // 1000-row cap silently truncated the full employee population
  // (already past 1000, with no filter at all), meaning lookups for an
  // arbitrary subset of employee ids (Postgres's default row order is
  // unspecified without an explicit sort) would silently come back
  // undefined. fetchAllPages() (see Employees.tsx's identical fix) pages
  // through `.range()` until the server's own exact count is fully met.
  // `id` is a unique, deterministic order for stable page boundaries.
  const rows = await fetchAllPages<EmployeeLiteRow>((rangeFrom, rangeTo, withExactCount) => {
    const q = withExactCount
      ? supabase.from('employees').select(EMPLOYEE_LITE_COLUMNS, { count: 'exact' })
      : supabase.from('employees').select(EMPLOYEE_LITE_COLUMNS);
    return q.order('id').range(rangeFrom, rangeTo);
  });
  return new Map(rows.map((row) => [row.id, toEmployeeLite(row)]));
}

export async function fetchActiveHikCentralPersonMappings(): Promise<ActiveMappingRow[]> {
  // Final Phase 2 release review: was a single unpaginated query -- the
  // exact same PostgREST 1000-row-cap silent-truncation risk already
  // fixed for fetchActiveNonDeletedEmployees/fetchAllEmployeesById just
  // above in this file (and Employees.tsx/PR#49, and the roster
  // functions in rosterService.ts). Active mappings trend 1:1 with the
  // active employee population (currently ~935 per rosterService.ts's
  // own count), so this was already within reach of the cap, not a
  // theoretical risk. A silent truncation here would feed directly into
  // the Evidence Centre's (and every other caller's) "automatic vs.
  // manual" reasoning via attendanceCalculationPreviewService.ts, so
  // this is fixed with the same fetchAllPages() pattern.
  const rows = await fetchAllPages<{ id: string; hikcentral_person_no: string; employee_id: string; match_method: string; confirmed_by: string | null; confirmed_at: string | null; created_at: string }>(
    (rangeFrom, rangeTo, withExactCount) => {
      const q = withExactCount
        ? supabase.from('hikcentral_person_mappings').select('id, hikcentral_person_no, employee_id, match_method, confirmed_by, confirmed_at, created_at', { count: 'exact' })
        : supabase.from('hikcentral_person_mappings').select('id, hikcentral_person_no, employee_id, match_method, confirmed_by, confirmed_at, created_at');
      return q.eq('is_active', true).order('id').range(rangeFrom, rangeTo);
    }
  );
  return rows.map((row) => ({
    id: row.id,
    hikcentralPersonNo: row.hikcentral_person_no,
    employeeId: row.employee_id,
    matchMethod: row.match_method,
    confirmedBy: row.confirmed_by,
    confirmedAt: row.confirmed_at,
    createdAt: row.created_at,
  }));
}

/**
 * Best-effort id -> full_name lookup for the "confirmed by" display on
 * the Mapped view. profiles' own SELECT RLS only allows a caller to see
 * their OWN profile, or (as a Business Admin) their tenant's profiles --
 * a non-admin confirmer's name may therefore be invisible to a different
 * non-admin viewer, in which case that id is simply absent from the
 * returned map and the UI falls back to showing nothing rather than
 * treating this as an error.
 */
export async function fetchProfileFullNamesById(ids: string[]): Promise<Map<string, string>> {
  const distinctIds = Array.from(new Set(ids.filter(Boolean)));
  if (distinctIds.length === 0) return new Map();
  const { data, error } = await supabase.from('profiles').select('id, full_name').in('id', distinctIds);
  if (error) return new Map(); // best-effort only -- never block the page on this
  return new Map((data || []).filter((r) => r.full_name).map((r) => [r.id as string, r.full_name as string]));
}

/**
 * Per-employee attendance-method/readiness detail, from
 * attendance_fingerprint_configuration_report() (see
 * supabase/migrations/20261206000000_attendance_method_authoritative_
 * engine_gate.sql PART 4). Folded into the Mapped tab's details panel
 * instead of a separate report page -- same RPC, same read-only
 * contract: this never writes a mapping, enables/disables
 * fingerprint_attendance_enabled, or changes attendance_method.
 */
export interface FingerprintConfigurationRow {
  employeeId: string;
  employeeNumber: string;
  fullName: string;
  company: string | null;
  workstation: string | null;
  attendanceMethod: 'MANUAL' | 'FINGERPRINT';
  hasActiveMapping: boolean;
  hikcentralPersonNo: string | null;
  fingerprintAttendanceEnabled: boolean | null;
  hasTerminalAssignment: boolean;
  assignedTerminalProvenance: string | null;
  hasActiveShiftPattern: boolean;
  hasActiveOffDayPattern: boolean;
  isAmbiguous: boolean;
  missingConfiguration: string[];
}

/**
 * Keyed by employee_id for O(1) lookup from the Mapped tab's row list.
 * Covers every active employee (not only mapped ones), since a MANUAL
 * employee with no mapping at all is still a valid, complete row here.
 */
export async function fetchFingerprintConfigurationByEmployee(): Promise<Map<string, FingerprintConfigurationRow>> {
  const result = new Map<string, FingerprintConfigurationRow>();
  const { data, error } = await supabase.rpc('attendance_fingerprint_configuration_report');
  if (error) throw error;
  for (const r of (data || []) as Array<{
    employee_id: string;
    employee_number: string;
    full_name: string;
    company: string | null;
    workstation: string | null;
    attendance_method: 'MANUAL' | 'FINGERPRINT';
    has_active_mapping: boolean;
    hikcentral_person_no: string | null;
    fingerprint_attendance_enabled: boolean | null;
    has_terminal_assignment: boolean;
    assigned_terminal_provenance: string | null;
    has_active_shift_pattern: boolean;
    has_active_off_day_pattern: boolean;
    is_ambiguous: boolean;
    missing_configuration: string[] | null;
  }>) {
    result.set(r.employee_id, {
      employeeId: r.employee_id,
      employeeNumber: r.employee_number,
      fullName: r.full_name,
      company: r.company,
      workstation: r.workstation,
      attendanceMethod: r.attendance_method,
      hasActiveMapping: r.has_active_mapping,
      hikcentralPersonNo: r.hikcentral_person_no,
      fingerprintAttendanceEnabled: r.fingerprint_attendance_enabled,
      hasTerminalAssignment: r.has_terminal_assignment,
      assignedTerminalProvenance: r.assigned_terminal_provenance,
      hasActiveShiftPattern: r.has_active_shift_pattern,
      hasActiveOffDayPattern: r.has_active_off_day_pattern,
      isAmbiguous: r.is_ambiguous,
      missingConfiguration: r.missing_configuration || [],
    });
  }
  return result;
}

export interface MappingConfirmationInput {
  hikcentralPersonNo: string;
  employeeId: string;
  matchMethod: 'manual' | 'suggested_name' | 'suggested_employee_number';
}

export type ConfirmMappingsOutcome = 'success' | 'unauthorized' | 'missing_rpc' | 'network_error' | 'unexpected_response';

export interface ConfirmMappingsResult {
  success: boolean;
  outcome: ConfirmMappingsOutcome;
  error?: string;
  confirmedCount?: number;
  alreadyMappedCount?: number;
}

const RPC_NOT_FOUND_CODE = 'PGRST202';

function isConfirmRpcSuccess(data: unknown): data is { confirmed_count: number; already_mapped_count: number } {
  return (
    typeof data === 'object' &&
    data !== null &&
    typeof (data as { confirmed_count?: unknown }).confirmed_count === 'number' &&
    typeof (data as { already_mapped_count?: unknown }).already_mapped_count === 'number'
  );
}

/**
 * Confirms one or more HikCentral Person No. -> employee mappings in a
 * single transactional RPC call (see
 * supabase/migrations/20261007140000_hikcentral_person_mapping_confirm_rpc.sql).
 * Every item here corresponds to an EXPLICIT human confirmation action
 * in the UI -- this function never selects or invents a mapping on its
 * own.
 */
export async function confirmHikCentralPersonMappings(
  confirmations: MappingConfirmationInput[]
): Promise<ConfirmMappingsResult> {
  try {
    const { data, error } = await supabase.rpc('confirm_hikcentral_person_mappings', {
      p_confirmations: confirmations.map((c) => ({
        hikcentral_person_no: c.hikcentralPersonNo,
        employee_id: c.employeeId,
        match_method: c.matchMethod,
      })),
    });

    if (error) {
      if (error.code === RPC_NOT_FOUND_CODE) {
        return {
          success: false,
          outcome: 'missing_rpc',
          error: 'Person Mapping confirmation is not available yet in this environment (database migration not applied).',
        };
      }
      return { success: false, outcome: 'unauthorized', error: error.message };
    }

    if (!isConfirmRpcSuccess(data)) {
      return { success: false, outcome: 'unexpected_response', error: 'Unexpected response from the server while confirming mappings.' };
    }

    return {
      success: true,
      outcome: 'success',
      confirmedCount: data.confirmed_count,
      alreadyMappedCount: data.already_mapped_count,
    };
  } catch {
    return { success: false, outcome: 'network_error', error: 'Network error while confirming mappings. Please try again.' };
  }
}
