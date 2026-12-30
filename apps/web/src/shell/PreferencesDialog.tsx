import { STAFF_ROLES, type StaffRole } from '@clinickel/core';
import {
  Button,
  Dialog,
  RadioGroup,
  SelectField,
  SettingsIcon,
  themePreferences,
} from '@clinickel/ui';
import { densityPreferences, type Preferences } from './preferences.ts';

export const roleNames: Record<StaffRole, string> = {
  owner: 'Owner',
  doctor: 'Doctor',
  receptionist: 'Receptionist',
  pharmacist: 'Pharmacist',
  lab: 'Lab',
  accountant: 'Accountant',
};

const themeNames = { system: 'Same as device', light: 'Light', dark: 'Dark' };
const densityNames = { auto: 'Suit my role', comfortable: 'Comfortable', compact: 'Compact' };

/** How this device shows the app. */
export function PreferencesDialog({ preferences }: { preferences: Preferences }) {
  return (
    <Dialog
      title="Display and role"
      trigger={
        <Button variant="quiet" className="px-2" aria-label="Display and role">
          <SettingsIcon />
        </Button>
      }
    >
      <SelectField
        label="View as"
        hint="There is no sign-in yet, so choose which role’s screens to see."
        value={preferences.role}
        onChange={(event) => {
          const role = STAFF_ROLES.find((value) => value === event.target.value);
          if (role) preferences.chooseRole(role);
        }}
        options={STAFF_ROLES.map((value) => ({ value, label: roleNames[value] }))}
      />
      <RadioGroup
        legend="Theme"
        options={themePreferences.map((value) => ({ value, label: themeNames[value] }))}
        value={preferences.theme}
        onChange={preferences.chooseTheme}
      />
      <RadioGroup
        legend="Spacing"
        options={densityPreferences.map((value) => ({ value, label: densityNames[value] }))}
        value={preferences.density}
        onChange={preferences.chooseDensity}
      />
    </Dialog>
  );
}
