import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// SAFEGUARD: Final Attendance Policy and Fingerprint Employee
// Configuration -- source-level pin for the new Fingerprint
// Configuration report page, same convention as absentDeductionDisplay
// .test.ts / payrollDeductionSnapshotUIWiring.test.ts (no React
// component-test infrastructure in this repo).
const source = fs.readFileSync(path.resolve(__dirname, './FingerprintConfigurationReport.tsx'), 'utf-8');

describe('FingerprintConfigurationReport.tsx', () => {
  it('calls the real RPC, never a client-side guess at configuration status', () => {
    expect(source).toMatch(/supabase\.rpc\('attendance_fingerprint_configuration_report'\)/);
  });

  it('never writes anything -- no mapping/terminal/method mutation call anywhere on this page', () => {
    expect(source).not.toMatch(/confirmHikCentralPersonMappings|setEmployeeHikCentralTerminals|setFingerprintAttendanceEnabled|\.update\(|\.insert\(/);
  });

  it('exports to CSV (this repo\'s established "Export to Excel" convention -- see terminalDuesPayrollExport.ts\'s own header)', () => {
    expect(source).toMatch(/import \{ toCsvRow \} from '\.\.\/utils\/csvExport'/);
    expect(source).toMatch(/Export to Excel/);
  });

  it('filters by attendance method and by missing-configuration state, and free-text searches company/workstation', () => {
    expect(source).toMatch(/methodFilter/);
    expect(source).toMatch(/issueFilter/);
    expect(source).toMatch(/r\.company \|\| ''\)\.toLowerCase\(\)\.includes\(term\)/);
    expect(source).toMatch(/r\.workstation \|\| ''\)\.toLowerCase\(\)\.includes\(term\)/);
  });

  it('groups rows by company/workstation using the server\'s own ordering, never a client-side re-sort', () => {
    expect(source).toMatch(/groupKey = \(r: ConfigRow\) => `\$\{r\.company \|\| '\(no company\)'\} \/ \$\{r\.workstation \|\| '\(no workstation\)'\}`/);
    expect(source).not.toMatch(/\.sort\(/);
  });
});
