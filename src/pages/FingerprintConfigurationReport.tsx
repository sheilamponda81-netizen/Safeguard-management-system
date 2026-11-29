// SAFEGUARD: Final Attendance Policy and Fingerprint Employee
// Configuration -- administrator report over attendance_fingerprint_
// configuration_report() (see supabase/migrations/20261205000000_
// attendance_method_and_coverage_trust.sql). Read-only: this page never
// writes a mapping, enables/disables fingerprint_attendance_enabled, or
// changes an employee's attendance_method -- those stay on the existing
// HikCentral Person Mapping / Employees pages. A MANUAL employee is
// never reported as missing fingerprint configuration -- the whole
// point of the attendance_method column this report is built on.
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Fingerprint, Search, FileDown, RefreshCw } from '../utils/icons';
import { Card, Button, Badge, PageHeader, EmptyState, Table, THead, TBody, TR, TH, TD, Input, StatCard } from '../components/ui';
import { supabase } from '../lib/supabase';
import { getErrorMessage } from '../utils/errorHandler';
import { toCsvRow } from '../utils/csvExport';
import { showNotification } from '../utils/clickHandlers';

interface ConfigRow {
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
  missing_configuration: string[] | null;
}

const MISSING_LABELS: Record<string, string> = {
  hikcentral_mapping_missing: 'HikCentral mapping missing',
  fingerprint_attendance_disabled: 'Fingerprint attendance disabled',
  terminal_or_access_point_missing: 'Terminal/access point missing',
  shift_pattern_missing: 'Shift pattern missing',
  off_day_pattern_missing: 'Off-day pattern missing',
};

type MethodFilter = 'all' | 'MANUAL' | 'FINGERPRINT';
type IssueFilter = 'all' | 'with_issues' | 'no_issues';

export default function FingerprintConfigurationReport() {
  const [rows, setRows] = useState<ConfigRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');

  const fetchData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase.rpc('attendance_fingerprint_configuration_report');
      if (error) throw error;
      setRows((data || []) as ConfigRow[]);
    } catch (err) {
      setLoadError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter(r => {
      if (methodFilter !== 'all' && r.attendance_method !== methodFilter) return false;
      const hasIssues = (r.missing_configuration || []).length > 0;
      if (issueFilter === 'with_issues' && !hasIssues) return false;
      if (issueFilter === 'no_issues' && hasIssues) return false;
      if (!term) return true;
      return (
        r.full_name.toLowerCase().includes(term) ||
        r.employee_number.toLowerCase().includes(term) ||
        (r.company || '').toLowerCase().includes(term) ||
        (r.workstation || '').toLowerCase().includes(term)
      );
    });
  }, [rows, search, methodFilter, issueFilter]);

  // Already ordered by (company, workstation, full_name) server-side --
  // grouped here visually by inserting a header row whenever either
  // changes, never re-sorted client-side (which could desync from what
  // the RPC itself considers "within scope").
  const groupKey = (r: ConfigRow) => `${r.company || '(no company)'} / ${r.workstation || '(no workstation)'}`;

  const summary = useMemo(() => {
    const fingerprintRows = rows.filter(r => r.attendance_method === 'FINGERPRINT');
    return {
      total: rows.length,
      manual: rows.filter(r => r.attendance_method === 'MANUAL').length,
      fingerprint: fingerprintRows.length,
      fingerprintWithIssues: fingerprintRows.filter(r => (r.missing_configuration || []).length > 0).length,
    };
  }, [rows]);

  const exportCsv = useCallback(() => {
    const header = toCsvRow([
      'Employee Number', 'Full Name', 'Company', 'Workstation', 'Attendance Method',
      'HikCentral Mapping', 'Fingerprint Attendance Enabled', 'Terminal/Access Point', 'Shift Pattern', 'Off-Day Pattern', 'Missing Configuration',
    ]);
    const lines = filteredRows.map(r => toCsvRow([
      r.employee_number,
      r.full_name,
      r.company || '',
      r.workstation || '',
      r.attendance_method,
      r.has_active_mapping ? 'Yes' : 'No',
      r.attendance_method === 'FINGERPRINT' ? (r.fingerprint_attendance_enabled ? 'Yes' : 'No') : 'N/A',
      r.has_terminal_assignment ? (r.assigned_terminal_provenance || 'Yes') : 'No',
      r.has_active_shift_pattern ? 'Yes' : 'No',
      r.has_active_off_day_pattern ? 'Yes' : 'No',
      (r.missing_configuration || []).map(m => MISSING_LABELS[m] || m).join('; '),
    ]));
    const csv = [header, ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fingerprint_configuration_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showNotification('Fingerprint configuration report exported!', 'success');
  }, [filteredRows]);

  let lastGroup: string | null = null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fingerprint Configuration"
        subtitle="Which employees use fingerprint attendance, and what configuration (if any) is still missing -- a MANUAL employee is never flagged here."
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={fetchData} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
            </Button>
            <Button variant="secondary" onClick={exportCsv} disabled={filteredRows.length === 0}>
              <FileDown size={14} /> Export to Excel
            </Button>
          </div>
        }
      />

      {loadError && (
        <Card className="p-4 bg-red-50 border-red-200 border">
          <p className="text-sm text-red-700">{loadError}</p>
        </Card>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard title="Total active employees" value={summary.total.toLocaleString()} icon={Fingerprint} accent="navy" />
        <StatCard title="Manual attendance" value={summary.manual.toLocaleString()} icon={Fingerprint} accent="blue" />
        <StatCard title="Fingerprint attendance" value={summary.fingerprint.toLocaleString()} icon={Fingerprint} accent="gold" />
        <StatCard title="Fingerprint with missing config" value={summary.fingerprintWithIssues.toLocaleString()} icon={Fingerprint} accent="green" />
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <Input
          icon={Search}
          placeholder="Search by name, employee number, company, or workstation..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value as MethodFilter)}
        >
          <option value="all">All methods</option>
          <option value="MANUAL">Manual only</option>
          <option value="FINGERPRINT">Fingerprint only</option>
        </select>
        <select
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
          value={issueFilter}
          onChange={(e) => setIssueFilter(e.target.value as IssueFilter)}
        >
          <option value="all">All configuration states</option>
          <option value="with_issues">With missing configuration</option>
          <option value="no_issues">Fully configured / not applicable</option>
        </select>
      </div>

      {loading ? (
        <Card className="p-8 text-center text-sm text-slate-500">Loading...</Card>
      ) : filteredRows.length === 0 ? (
        <EmptyState icon={Fingerprint} title="No matching employees" description="No active employee matches the current search/filters." />
      ) : (
        <Card className="p-0 overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>Employee</TH>
                <TH>Company / Workstation</TH>
                <TH>Method</TH>
                <TH>HikCentral Mapping</TH>
                <TH>Terminal</TH>
                <TH>Shift / Off-Day</TH>
                <TH>Missing Configuration</TH>
              </TR>
            </THead>
            <TBody>
              {filteredRows.map((r) => {
                const g = groupKey(r);
                const showGroupHeader = g !== lastGroup;
                lastGroup = g;
                const missing = r.missing_configuration || [];
                return (
                  <React.Fragment key={r.employee_id}>
                    {showGroupHeader && (
                      <TR>
                        <TD colSpan={7} className="bg-slate-50 font-semibold text-xs uppercase tracking-wide text-slate-600">{g}</TD>
                      </TR>
                    )}
                    <TR>
                      <TD>
                        <div className="font-medium">{r.full_name}</div>
                        <div className="text-xs text-slate-500">{r.employee_number}</div>
                      </TD>
                      <TD className="text-xs text-slate-500">{r.company || '--'} / {r.workstation || '--'}</TD>
                      <TD>
                        <Badge color={r.attendance_method === 'FINGERPRINT' ? 'gold' : 'gray'}>{r.attendance_method}</Badge>
                      </TD>
                      <TD className="text-xs">
                        {r.has_active_mapping
                          ? (r.fingerprint_attendance_enabled ? 'Mapped, enabled' : 'Mapped, disabled')
                          : '--'}
                      </TD>
                      <TD className="text-xs">{r.has_terminal_assignment ? (r.assigned_terminal_provenance || 'Yes') : '--'}</TD>
                      <TD className="text-xs">{r.has_active_shift_pattern ? 'Shift ✓' : 'Shift --'} / {r.has_active_off_day_pattern ? 'Off-day ✓' : 'Off-day --'}</TD>
                      <TD>
                        {missing.length === 0 ? (
                          <span className="text-xs text-green-600">{r.attendance_method === 'FINGERPRINT' ? 'Fully configured' : 'Not applicable'}</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {missing.map(m => (
                              <Badge key={m} color="red">{MISSING_LABELS[m] || m}</Badge>
                            ))}
                          </div>
                        )}
                      </TD>
                    </TR>
                  </React.Fragment>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
