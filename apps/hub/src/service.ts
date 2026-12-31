/** How each operating system is told to start the hub at boot, before anyone signs in. */
import { join } from 'node:path';

export interface ServiceOptions {
  root: string;
  /** The account it runs as: not root, which Postgres refuses. */
  user: string;
  ports: number[];
}

export interface ServiceDefinition {
  file: { path: string; content: string };
  /** Run in order, as an administrator. */
  commands: string[][];
  /** Commands that may fail on a first install, run before the others. */
  before: string[][];
  stop: string;
}

const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function launchd({ root, user }: ServiceOptions): ServiceDefinition {
  const label = 'in.clinickel.hub';
  const path = `/Library/LaunchDaemons/${label}.plist`;
  const args = [join(root, 'node'), join(root, 'supervisor.mjs')];
  return {
    file: {
      path,
      content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>UserName</key><string>${xml(user)}</string>
  <key>ProgramArguments</key>
  <array>${args.map((a) => `<string>${xml(a)}</string>`).join('')}</array>
  <key>WorkingDirectory</key><string>${xml(root)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ExitTimeOut</key><integer>40</integer>
</dict>
</plist>
`,
    },
    before: [['launchctl', 'bootout', 'system', path]],
    commands: [['launchctl', 'bootstrap', 'system', path]],
    stop: `sudo launchctl bootout system ${path}`,
  };
}

function systemd({ root, user }: ServiceOptions): ServiceDefinition {
  // Quoted, with systemd's specifiers escaped, so that any folder name works.
  const quote = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`;
  return {
    file: {
      path: '/etc/systemd/system/clinickel-hub.service',
      content: `[Unit]
Description=Clinickel clinic hub
After=network.target

[Service]
User=${user}
ExecStart=${quote(join(root, 'node'))} ${quote(join(root, 'supervisor.mjs'))}
Restart=always
RestartSec=5
# The supervisor stops the server, which stops the database.
KillMode=mixed
TimeoutStopSec=40

[Install]
WantedBy=multi-user.target
`,
    },
    before: [],
    commands: [
      ['systemctl', 'daemon-reload'],
      ['systemctl', 'enable', 'clinickel-hub'],
      ['systemctl', 'restart', 'clinickel-hub'],
    ],
    stop: 'sudo systemctl stop clinickel-hub',
  };
}

/** A scheduled task at start-up, as Windows' own low-privilege service account. */
function windowsTask({ root, ports }: ServiceOptions): ServiceDefinition {
  const account = 'NT AUTHORITY\\LocalService';
  const path = join(root, 'clinickel-hub-task.xml');
  return {
    file: {
      path,
      content: `<?xml version="1.0"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><BootTrigger><Enabled>true</Enabled></BootTrigger></Triggers>
  <Principals><Principal id="hub"><UserId>S-1-5-19</UserId></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
  </Settings>
  <Actions Context="hub">
    <Exec>
      <Command>${xml(join(root, 'node.exe'))}</Command>
      <Arguments>"${xml(join(root, 'supervisor.mjs'))}"</Arguments>
      <WorkingDirectory>${xml(root)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`,
    },
    before: [['schtasks', '/End', '/TN', 'ClinickelHub']],
    commands: [
      // Windows ignores file modes: this is what keeps the keys and records private.
      [
        'icacls',
        root,
        '/inheritance:r',
        '/grant:r',
        `${account}:(OI)(CI)F`,
        '*S-1-5-32-544:(OI)(CI)F',
        '*S-1-5-18:(OI)(CI)F',
      ],
      ...ports.map((port) => [
        'netsh',
        'advfirewall',
        'firewall',
        'add',
        'rule',
        `name=Clinickel ${port}`,
        'dir=in',
        'action=allow',
        'protocol=TCP',
        `localport=${port}`,
        'profile=private',
      ]),
      ['schtasks', '/Create', '/F', '/TN', 'ClinickelHub', '/XML', path],
      ['schtasks', '/Run', '/TN', 'ClinickelHub'],
    ],
    stop: 'schtasks /End /TN ClinickelHub',
  };
}

export function serviceFor(platform: string, options: ServiceOptions): ServiceDefinition {
  if (platform === 'darwin') return launchd(options);
  if (platform === 'linux') return systemd(options);
  if (platform === 'win32') return windowsTask(options);
  throw new Error(`No start-on-boot for ${platform}`);
}
