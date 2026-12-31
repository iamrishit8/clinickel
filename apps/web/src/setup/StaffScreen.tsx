import { ClinicData } from './ClinicData.tsx';
import { StaffList } from './StaffList.tsx';

export function StaffScreen({ staffId }: { staffId: string }) {
  return (
    <ClinicData>
      {(clinic, refresh) => <StaffList clinic={clinic} staffId={staffId} refresh={refresh} />}
    </ClinicData>
  );
}
